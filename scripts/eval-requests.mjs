// `pnpm eval:requests`: one pass over the `eval-request` issues (docs/specs/harness-eval-on-request.md).
// Takes the request it had started, or else the oldest open one, runs and reviews each task, comments
// the result and closes the issue. `Eval: main` has the harness on `main` and `Eval: plain` none,
// each next to the last tested version; `Eval: #<pr>` compares that merged PR with the commit before.
// For `Eval: main`, a task that passed in the last tested version and now fails is run once more.
// A request with another title, for a PR that can't be tested, or that doesn't fit in the month's
// budget is closed. A test stops, and posts what it has, when the budget runs out or after three
// crashes in a row; closing its issue stops it too.
// Writes to eval-runs/ here.
// Every session is paid with ANTHROPIC_API_KEY and runs in a box (eval-box.mjs): without either,
// none starts, and the issue says why. `--install` writes the systemd timer that starts a pass
// every 5 minutes, and `--uninstall` removes it (eval-listener.mjs).
// Exits 0 when there is nothing more to do, also while it waits 30 minutes after a failed session
// or another pass runs; 1 when a session was interrupted or leaked (a later pass goes on from it);
// 2 on any other error (one `eval-requests:` line on stderr).
// HARNESS_EVAL_TASKS names another task file. Node built-ins only.
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { boxKey, useBox } from "./eval-box.mjs";
import { boxFailure, git, must, repeated, saved, write } from "./eval-copy.mjs";
import { requested } from "./eval-kinds.mjs";
import { install, uninstall } from "./eval-listener.mjs";
import { centsLeft, estimate, fits, monthSpend, perRun } from "./eval-money.mjs";
import { lock, silence, tooManyCrashes, tracked, waitingUntil } from "./eval-progress.mjs";
import { comparable, mergedBetween, resultText, sideOf } from "./eval-result.mjs";
import { dollars } from "./eval-report.mjs";
import { reviewRun, summary } from "./eval-review.mjs";
import { suspects } from "./eval-verdict.mjs";
import { firstLine, hiddenFrom, needsReview, readConfig, runOne, save } from "./harness-eval.mjs";

/** @typedef {import("./harness-eval.mjs").Config & { harness: string, budgetUsd?: number }} Config */
/** @typedef {import("./eval-kinds.mjs").Run} Run */
/** What a request froze when it started: `request.json`.
 * @typedef {import("./eval-kinds.mjs").Tested & { model: string, url: string, runs: Run[],
 *   done?: boolean, finished?: string, stopped?: string }} Request `url` is the issue's, once done
 * the result comment's. `stopped` says why the test did not finish. */
/** @typedef {{ number: number, title: string, html_url: string, created_at: string,
 *   pull_request?: object }} Issue */

const ISSUES = "repos/{owner}/{repo}/issues";
// Hidden in a comment, so a pass after a crash knows that it was posted.
const STARTED = "<!-- eval-requests: start -->";
const TESTED = "<!-- eval-requests: already tested -->";
const RESULT = "<!-- eval-requests: result -->";
// With the reason: a request can be reopened, and refused for another one.
const refused = (/** @type {string} */ why) => `<!-- eval-requests: refused: ${why} -->`;
const SILENT = "<!-- eval-requests: no finished run -->";

/** One REST call. `gh` needs its token, so it gets the whole environment. @type {(method: string, path: string, fields?: Record<string, string>) => any} */
function gh(method, path, fields = {}) {
  const body = Object.entries(fields).flatMap(([key, value]) => ["-f", `${key}=${value}`]);
  const args = ["api", "-X", method, path, ...body];
  return JSON.parse(must(process.cwd(), "gh", args, process.env).toString());
}

/** Comments, unless the signed-in user already has a comment with `mark` there. Returns the comment's URL. @type {(issue: number, mark: string, text: string) => string} */
function commentOnce(issue, mark, text) {
  const path = `${ISSUES}/${issue}/comments`;
  const { login } = gh("GET", "user");
  for (let page = 1; ; page++) {
    /** @type {{ body: string, html_url: string, user: { login: string } }[]} */
    const list = gh("GET", `${path}?per_page=100&page=${page}`);
    const found = list.find((c) => c.user.login === login && c.body.includes(mark));
    if (found) return found.html_url;
    if (list.length < 100) break;
  }
  return gh("POST", path, { body: `${text}\n\n${mark}` }).html_url;
}

const close = (/** @type {number} */ issue) =>
  gh("PATCH", `${ISSUES}/${issue}`, { state: "closed" });

/** @type {(requests: string, issue: number | string) => Request | undefined} */
const requestOf = (requests, issue) => saved(requests, String(issue), "request");

/** True for `Eval: main`: a PR's test and `plain` are no version of `main`.
 * @type {(tested: { setup: string, pr?: number }) => boolean} */
const ofMain = ({ setup, pr }) => setup !== "plain" && !pr;

/**
 * The test of `main` that finished last, but never `own` or a stopped one. One written by hand may
 * lack `finished`: it counts as older, and between two of those the newer issue wins.
 * @type {(requests: string, own: number) => { out: string, request: Request } | undefined}
 */
function lastDone(requests, own) {
  const folders = existsSync(requests) ? readdirSync(requests) : [];
  return folders
    .filter((folder) => folder !== String(own))
    .flatMap((folder) => {
      const request = requestOf(requests, folder);
      return request?.done && !request.stopped && ofMain(request)
        ? [{ folder, out: join(requests, folder), request }]
        : [];
    })
    .sort(
      (a, b) =>
        (a.request.finished ?? "").localeCompare(b.request.finished ?? "") ||
        Number(a.folder) - Number(b.folder),
    )
    .at(-1);
}

/** The pull request, or nothing if there is none. Any other error of `gh` ends the pass.
 * @type {(pr: number) => import("./eval-kinds.mjs").Pull | undefined} */
function pull(pr) {
  try {
    return gh("GET", `repos/{owner}/{repo}/pulls/${pr}`);
  } catch (error) {
    if (firstLine(error).includes("(HTTP 404)")) return undefined;
    throw error;
  }
}

/** The bare clone at `path` of `url`, up to date. @type {(url: string, path: string) => void} */
function mirror(url, path) {
  if (!existsSync(path)) git(process.cwd(), "clone", "-q", "--bare", url, path);
  git(path, "fetch", "-q", url, "+refs/heads/*:refs/heads/*");
}

/** Why a pass starts no further session: `stopped` ends the test, the others leave it as it is.
 * @typedef {{ stopped: string } | { closed: true } | { until: Date } | { interrupted: true }} Halt */

/** Why no session can start on this machine, if none can. @type {() => string | undefined} */
function cantRun() {
  if (!boxKey()) return "ANTHROPIC_API_KEY is missing or empty in `~/.config/harness-eval/env`.";
  const why = boxFailure();
  return why === undefined ? undefined : `the box for a session does not start: ${why}`;
}

/**
 * What to check before each session. A run needs its expected cost with the review to be left, a
 * review any money at all.
 * @type {(issue: number, out: string, config: Config, setup?: Run["setup"]) => Halt | undefined}
 */
function halt(issue, out, { budgetUsd, caps }, setup) {
  if (gh("GET", `${ISSUES}/${issue}`).state !== "open") return { closed: true };
  const stopped = tooManyCrashes(out) ?? cantRun();
  if (stopped) return { stopped };
  const requests = join(out, "..");
  const left = centsLeft(budgetUsd, monthSpend(requests, caps).usd);
  if (!(setup ? fits(perRun(requests, setup), left) : left > 0)) {
    return { stopped: "the budget has no room for the next session." };
  }
  const until = waitingUntil(out);
  return until && { until };
}

/** What a session that has to be repeated leaves. @type {(out: string) => Halt} */
function afterFailed(out) {
  const crashes = tooManyCrashes(out);
  return crashes ? { stopped: crashes } : { interrupted: true };
}

/**
 * Runs and reviews what the request still lacks. Returns why it could not finish, if it could not.
 * @type {(issue: number, out: string, config: Config, request: Request) => Halt | undefined}
 */
function test(issue, out, config, request) {
  const { model, runs: list } = request;
  const runs = join(out, "../..");
  const bare = join(runs, "repo.git");
  const harness = join(runs, "harness.git");
  for (const { task: name, repeat, arm, first, setup } of list) {
    // The runs before a PR have their own harness.
    const side = arm === "before" && request.before ? request.before : request;
    const commit = /** @type {string} */ (side.commit);
    const version = /** @type {string} */ (side.version);
    const task = config.tasks.find((t) => t.name === name);
    if (!task) throw new Error(`unknown task ${JSON.stringify(name)}`);
    const id = `${name}-${repeat}-${setup}`;
    const old = saved(out, "results", id);
    if (!old || repeated(old.outcome)) {
      const halted = halt(issue, out, config, setup);
      if (halted) return halted;
      const failed = tracked(out, () => {
        const current = setup === "current" ? { harness, commit, version } : undefined;
        const at = { runs, out, bare };
        runOne(at, { ...config, model }, task, { repeat, setup, first, current });
        return saved(out, "results", id);
      });
      if (failed) return afterFailed(out);
    }
    const result = saved(out, "results", id);
    if (!needsReview(out, id, result)) continue;
    const halted = halt(issue, out, config);
    if (halted) return halted;
    const failed = tracked(out, () => {
      const hidden = hiddenFrom(runs, config.hide);
      const { testMinutes } = config.caps;
      const review = reviewRun({ runs: out, bare, model, hidden, task, testMinutes }, result);
      const own = { commit: side.commit, version: side.version };
      save(out, "reviews", id, { ...review, ...own }, { review: true });
      process.stdout.write(`${id}: ${summary(review)}\n`);
      return review;
    });
    if (failed) return afterFailed(out);
  }
  return undefined;
}

/** The second runs that are still to be added: none once any was, or with nothing to compare.
 * @type {(requests: string, issue: number, request: Request) => Run[]} */
function secondRuns(requests, issue, request) {
  if (!ofMain(request)) return [];
  const last = lastDone(requests, issue);
  if (!last || request.runs.some((run) => run.extra)) return [];
  const now = sideOf(join(requests, String(issue)), request);
  const before = comparable(now, sideOf(last.out, last.request));
  if (!before) return [];
  const failing = suspects(now.rows, before.rows, before.extra);
  return request.runs
    .filter((run) => failing.includes(run.task))
    .map((run) => ({ ...run, repeat: 2, extra: true }));
}

function main(/** @type {string[]} */ args) {
  if (args.join(" ") === "--install") return install();
  if (args.join(" ") === "--uninstall") return uninstall();
  if (args.length) throw new Error("usage: eval-requests [--install | --uninstall]");
  // Out of the environment, so that no `gh`, `git` or session of this pass inherits it. The
  // service's own `git pull`, before this, does have it.
  useBox(process.env.ANTHROPIC_API_KEY);
  delete process.env.ANTHROPIC_API_KEY;
  const runs = resolve("eval-runs");
  // Before any `gh` call, so that two passes never act on the same issue.
  if (!lock(runs)) return void process.stdout.write("eval-requests: already running\n");
  const requests = join(runs, "requests");
  /** @type {Issue[]} */
  const listed = gh(
    "GET",
    `${ISSUES}?labels=eval-request&state=open&per_page=100&sort=created&direction=asc`,
  );
  // The list has pull requests too.
  const open = listed
    .filter((i) => !i.pull_request)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const started = open.find((i) => requestOf(requests, i.number)?.done === false);
  const issue = started ?? open[0];
  if (!issue) return void process.stdout.write("eval-requests: no request\n");
  let request = requestOf(requests, issue.number);
  // Finished, but the pass ended before the issue was closed.
  if (request?.done) return void close(issue.number);

  /** @type {Config} */
  const config = readConfig();
  const harness = join(runs, "harness.git");
  mirror(config.repo, join(runs, "repo.git"));
  mirror(config.harness, harness);
  const out = join(requests, String(issue.number));
  const freeze = (/** @type {Request} */ data) =>
    write(join(out, "request.json"), `${JSON.stringify(data, null, 2)}\n`);

  /** For a request that starts no session. */
  const answer = (/** @type {string} */ mark, /** @type {string} */ text) => {
    commentOnce(issue.number, mark, text);
    close(issue.number);
  };
  const refuse = (/** @type {string} */ why) => answer(refused(why), `Not started: ${why}`);
  if (!request) {
    const { model, tasks } = config;
    const asked = requested(issue.title.trim(), { harness, tasks, pull });
    if ("refused" in asked) return refuse(asked.refused);
    const { tested, runs: list } = asked;
    const last = lastDone(requests, issue.number)?.request;
    // Only a test of `main` is free when it was done before.
    if (ofMain(tested) && last?.version === tested.version && last?.model === model) {
      const text = `Harness version ${tested.version} is already tested with ${model}: ${last?.url}`;
      return answer(TESTED, text);
    }
    const cant = cantRun();
    if (cant) return refuse(cant);
    const cost = estimate(requests, list);
    const left = centsLeft(config.budgetUsd, monthSpend(requests, config.caps).usd);
    if (!fits(cost, left)) {
      const why = Number.isFinite(config.budgetUsd)
        ? `the estimate is ${dollars(cost)}, and ${dollars(Math.max(left, 0) / 100)} of this month's ${dollars(Number(config.budgetUsd))} budget is left.`
        : "the task file names no monthly budget (`budgetUsd`).";
      return refuse(why);
    }
    request = { ...tested, model, url: issue.html_url, runs: list, done: false };
    // Before the comment: what it says is what the test does, also after a crash.
    freeze(request);
  }

  const cost = dollars(estimate(requests, request.runs));
  const { commit, version, model, pr, before } = request;
  const harnessAt = (/** @type {string=} */ at, /** @type {string=} */ of) =>
    `the harness of ${at} (version ${of?.slice(0, 7)})`;
  let what = commit ? harnessAt(commit, version) : "with no harness";
  if (before) {
    what = `#${pr}, ${harnessAt(before.commit, before.version)} against ${harnessAt(commit, version)},`;
  }
  commentOnce(
    issue.number,
    STARTED,
    `Testing ${what} with ${model}: ${request.runs.length} runs, estimated ${cost}.`,
  );

  /** Saved before it is posted, so a later pass only posts: it never goes on with the test. */
  const stop = (/** @type {Request} */ data, /** @type {string} */ stopped) => {
    freeze({ ...data, stopped });
    post({ ...data, stopped });
  };
  const post = (/** @type {Request} */ data) => {
    const last = lastDone(requests, issue.number);
    const { pr, setup, stopped } = data;
    const arm = (/** @type {string} */ name) => data.runs.filter((run) => run.arm === name);
    const now = sideOf(out, data.before ? { ...data, runs: arm("with") } : data);
    const before = data.before
      ? sideOf(out, { ...data.before, runs: arm("before") })
      : last && sideOf(last.out, last.request);
    let prs;
    if (pr) prs = [pr];
    // No harness is no later version.
    else if (before?.version && setup === "current") {
      prs = mergedBetween(harness, before.version, String(data.version));
    }
    const spend = monthSpend(requests, config.caps);
    const text = resultText({ now, before, prs, pr, stopped, spend, budget: config.budgetUsd });
    const url = commentOnce(issue.number, RESULT, text);
    // The result, then `done`, then closed: a pass that ends in between takes it up from here.
    freeze({ ...data, url, done: true, finished: new Date().toISOString() });
    close(issue.number);
  };
  if (request.stopped) return post(request);

  let halted;
  try {
    halted = test(issue.number, out, config, request);
    const more = halted ? [] : secondRuns(requests, issue.number, request);
    if (more.length) {
      request = { ...request, runs: [...request.runs, ...more] };
      // Before they start, so a later pass goes on with them.
      freeze(request);
      halted = test(issue.number, out, config, request);
    }
  } catch (error) {
    // The third crash in a row stops the test now, and the error is still reported.
    const crashes = tooManyCrashes(out);
    if (crashes) stop(request, crashes);
    throw error;
  }
  if (!halted) return post(request);
  if ("stopped" in halted) return stop(request, halted.stopped);
  if ("closed" in halted) return;
  if ("until" in halted) {
    process.stdout.write(`eval-requests: waiting until ${halted.until.toISOString()}\n`);
  } else process.exitCode = 1;
  const quiet = silence(out);
  if (quiet) commentOnce(issue.number, SILENT, quiet);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`eval-requests: ${firstLine(error)}\n`);
  process.exitCode = 2;
}
