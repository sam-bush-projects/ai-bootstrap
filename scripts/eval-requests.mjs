// `pnpm eval:requests`: one pass over the `eval-request` issues (docs/specs/harness-eval-on-request.md).
// Takes the request it had started, or else the oldest open `Eval: main`, runs and reviews each task
// with the harness on `main`, comments the result next to the last one and closes the issue.
// A task that passed in the last tested version and now fails is run once more, before the result.
// A request that doesn't fit in the month's budget is closed. A test stops, and posts what it has,
// when the budget runs out or after three crashes in a row; closing its issue stops it too.
// Writes to eval-runs/ here.
// Don't run it by hand without ANTHROPIC_API_KEY: until the key check exists, the sessions would
// use the signed-in plan.
// Exits 0 when there is nothing more to do, also while it waits 30 minutes after a failed session
// or another pass runs; 1 when a session was interrupted or leaked (a later pass goes on from it);
// 2 on any other error (one `eval-requests:` line on stderr).
// HARNESS_EVAL_TASKS names another task file. Node built-ins only.
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, must, repeated, saved, write } from "./eval-copy.mjs";
import { harnessVersion } from "./eval-current.mjs";
import { centsLeft, estimate, fits, monthSpend, perRun } from "./eval-money.mjs";
import { lock, silence, tooManyCrashes, tracked, waitingUntil } from "./eval-progress.mjs";
import { comparable, mergedBetween, resultText, sideOf } from "./eval-result.mjs";
import { dollars } from "./eval-report.mjs";
import { reviewRun, summary } from "./eval-review.mjs";
import { suspects } from "./eval-verdict.mjs";
import { firstLine, hiddenFrom, needsReview, readConfig, runOne, save } from "./harness-eval.mjs";

/** @typedef {import("./harness-eval.mjs").Config & { harness: string, budgetUsd?: number }} Config */
/** @typedef {{ task: string, repeat: number, arm: string, setup: "current", commit: string,
 *   extra?: boolean }} Run `extra` is the second run of a task that failed. */
/** What a request froze when it started: `request.json`.
 * @typedef {{ setup: "current", commit: string, version: string, model: string, url: string,
 *   runs: Run[], done?: boolean, finished?: string, stopped?: string }} Request `url` is the
 * issue's, once done the result comment's. `stopped` says why the test did not finish. */
/** @typedef {{ number: number, title: string, html_url: string, created_at: string,
 *   pull_request?: object }} Issue */

const ISSUES = "repos/{owner}/{repo}/issues";
// Hidden in a comment, so a pass after a crash knows that it was posted.
const STARTED = "<!-- eval-requests: start -->";
const TESTED = "<!-- eval-requests: already tested -->";
const RESULT = "<!-- eval-requests: result -->";
const REFUSED = "<!-- eval-requests: refused -->";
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

/**
 * The request that finished last, but never `own` or a stopped one. One written by hand may lack
 * `finished`: it counts as older, and between two of those the newer issue wins.
 * @type {(requests: string, own: number) => { out: string, request: Request } | undefined}
 */
function lastDone(requests, own) {
  const folders = existsSync(requests) ? readdirSync(requests) : [];
  return folders
    .filter((folder) => folder !== String(own))
    .flatMap((folder) => {
      const request = requestOf(requests, folder);
      return request?.done && !request.stopped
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

/** The bare clone at `path` of `url`, up to date. @type {(url: string, path: string) => void} */
function mirror(url, path) {
  if (!existsSync(path)) git(process.cwd(), "clone", "-q", "--bare", url, path);
  git(path, "fetch", "-q", url, "+refs/heads/*:refs/heads/*");
}

/** Why a pass starts no further session: `stopped` ends the test, the others leave it as it is.
 * @typedef {{ stopped: string } | { closed: true } | { until: Date } | { interrupted: true }} Halt */

/**
 * What to check before each session. A run needs its expected cost with the review to be left, a
 * review any money at all.
 * @type {(issue: number, out: string, config: Config, setup?: "current") => Halt | undefined}
 */
function halt(issue, out, { budgetUsd, caps }, setup) {
  if (gh("GET", `${ISSUES}/${issue}`).state !== "open") return { closed: true };
  const crashes = tooManyCrashes(out);
  if (crashes) return { stopped: crashes };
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
function test(issue, out, config, { commit, version, model, runs: list }) {
  const runs = join(out, "../..");
  const bare = join(runs, "repo.git");
  const harness = join(runs, "harness.git");
  for (const { task: name, repeat, setup } of list) {
    const task = config.tasks.find((t) => t.name === name);
    if (!task) throw new Error(`unknown task ${JSON.stringify(name)}`);
    const id = `${name}-${repeat}-${setup}`;
    const old = saved(out, "results", id);
    if (!old || repeated(old.outcome)) {
      const halted = halt(issue, out, config, setup);
      if (halted) return halted;
      const failed = tracked(out, () => {
        const current = { harness, commit, version };
        const at = { runs, out, bare };
        runOne(at, { ...config, model }, task, { repeat, setup, current });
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
      save(out, "reviews", id, { ...review, commit, version }, { review: true });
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

function main() {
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
    .filter((i) => !i.pull_request && i.title.trim() === "Eval: main")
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

  if (!request) {
    const commit = git(harness, "rev-parse", "refs/heads/main");
    const version = harnessVersion(harness, commit);
    const { model } = config;
    const last = lastDone(requests, issue.number)?.request;
    if (last?.version === version && last.model === model) {
      const text = `Harness version ${version} is already tested with ${model}: ${last.url}`;
      commentOnce(issue.number, TESTED, text);
      return void close(issue.number);
    }
    const list = config.tasks.map(
      ({ name }) =>
        /** @type {Run} */ ({ task: name, repeat: 1, arm: "current", setup: "current", commit }),
    );
    const cost = estimate(requests, list);
    const left = centsLeft(config.budgetUsd, monthSpend(requests, config.caps).usd);
    if (!fits(cost, left)) {
      const why = Number.isFinite(config.budgetUsd)
        ? `the estimate is ${dollars(cost)}, and ${dollars(Math.max(left, 0) / 100)} of this month's ${dollars(Number(config.budgetUsd))} budget is left.`
        : "the task file names no monthly budget (`budgetUsd`).";
      commentOnce(issue.number, REFUSED, `Not started: ${why}`);
      return void close(issue.number);
    }
    const about = { setup: /** @type {const} */ ("current"), commit, version, model };
    request = { ...about, url: issue.html_url, runs: list, done: false };
    // Before the comment: what it says is what the test does, also after a crash.
    freeze(request);
  }

  const cost = dollars(estimate(requests, request.runs));
  const { commit, version, model } = request;
  commentOnce(
    issue.number,
    STARTED,
    `Testing the harness of ${commit} (version ${version.slice(0, 7)}) with ${model}: ${request.runs.length} runs, estimated ${cost}.`,
  );

  /** Saved before it is posted, so a later pass only posts: it never goes on with the test. */
  const stop = (/** @type {Request} */ data, /** @type {string} */ stopped) => {
    freeze({ ...data, stopped });
    post({ ...data, stopped });
  };
  const post = (/** @type {Request} */ data) => {
    const last = lastDone(requests, issue.number);
    const now = sideOf(out, data);
    const before = last && sideOf(last.out, last.request);
    const prs = before ? mergedBetween(harness, before.version, data.version) : [];
    const spend = monthSpend(requests, config.caps);
    const { stopped } = data;
    const text = resultText({ now, before, prs, stopped, spend, budget: config.budgetUsd });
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
  main();
} catch (error) {
  process.stderr.write(`eval-requests: ${firstLine(error)}\n`);
  process.exitCode = 2;
}
