// `pnpm eval:requests`: one pass over the `eval-request` issues (docs/specs/harness-eval-on-request.md).
// Takes the request it had started, or else the oldest open `Eval: main`, runs and reviews each task
// with the harness on `main`, and closes the issue. Writes to eval-runs/ here.
// Don't run it by hand without ANTHROPIC_API_KEY: until the key check exists, the sessions would
// use the signed-in plan.
// Exits 0 when there is nothing more to do; 1 when a session was interrupted or leaked (the next
// pass goes on from it); 2 on any other error (one `eval-requests:` line on stderr).
// HARNESS_EVAL_TASKS names another task file. Node built-ins only.
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, must, repeated, saved, write } from "./eval-copy.mjs";
import { harnessVersion } from "./eval-current.mjs";
import { estimate } from "./eval-money.mjs";
import { reviewRun, summary } from "./eval-review.mjs";
import { firstLine, hiddenFrom, needsReview, readConfig, runOne, save } from "./harness-eval.mjs";

/** @typedef {import("./harness-eval.mjs").Config & { harness: string }} Config */
/** @typedef {{ task: string, repeat: number, arm: string, setup: "current", commit: string }} Run */
/** What a request froze when it started: `request.json`.
 * @typedef {{ setup: "current", commit: string, version: string, model: string, url: string,
 *   runs: Run[], done?: boolean }} Request */
/** @typedef {{ number: number, title: string, html_url: string, created_at: string,
 *   pull_request?: object }} Issue */

const ISSUES = "repos/{owner}/{repo}/issues";
// Hidden in a comment, so a pass after a crash knows that it was posted.
const STARTED = "<!-- eval-requests: start -->";
const TESTED = "<!-- eval-requests: already tested -->";

/** One REST call. `gh` needs its token, so it gets the whole environment. @type {(method: string, path: string, fields?: Record<string, string>) => any} */
function gh(method, path, fields = {}) {
  const body = Object.entries(fields).flatMap(([key, value]) => ["-f", `${key}=${value}`]);
  const args = ["api", "-X", method, path, ...body];
  return JSON.parse(must(process.cwd(), "gh", args, process.env).toString());
}

/** Comments, unless the signed-in user already has a comment with `mark` there. @type {(issue: number, mark: string, text: string) => void} */
function commentOnce(issue, mark, text) {
  const path = `${ISSUES}/${issue}/comments`;
  const { login } = gh("GET", "user");
  for (let page = 1; ; page++) {
    /** @type {{ body: string, user: { login: string } }[]} */
    const list = gh("GET", `${path}?per_page=100&page=${page}`);
    if (list.some((c) => c.user.login === login && c.body.includes(mark))) return;
    if (list.length < 100) break;
  }
  gh("POST", path, { body: `${text}\n\n${mark}` });
}

const close = (/** @type {number} */ issue) =>
  gh("PATCH", `${ISSUES}/${issue}`, { state: "closed" });

/** @type {(requests: string, issue: number | string) => Request | undefined} */
const requestOf = (requests, issue) => saved(requests, String(issue), "request");

/** The finished request of the newest issue. @type {(requests: string) => Request | undefined} */
function lastDone(requests) {
  const folders = existsSync(requests) ? readdirSync(requests) : [];
  for (const folder of folders.sort((a, b) => Number(b) - Number(a))) {
    const request = requestOf(requests, folder);
    if (request?.done) return request;
  }
}

/** The bare clone at `path` of `url`, up to date. @type {(url: string, path: string) => void} */
function mirror(url, path) {
  if (!existsSync(path)) git(process.cwd(), "clone", "-q", "--bare", url, path);
  git(path, "fetch", "-q", url, "+refs/heads/*:refs/heads/*");
}

/**
 * Runs and reviews what the request still lacks. False when a session has to be repeated.
 * @type {(runs: string, out: string, config: Config, request: Request) => boolean}
 */
function test(runs, out, config, { commit, version, model, runs: list }) {
  const bare = join(runs, "repo.git");
  const harness = join(runs, "harness.git");
  for (const { task: name, repeat, setup } of list) {
    const task = config.tasks.find((t) => t.name === name);
    if (!task) throw new Error(`unknown task ${JSON.stringify(name)}`);
    const id = `${name}-${repeat}-${setup}`;
    const old = saved(out, "results", id);
    if (!old || repeated(old.outcome)) {
      const current = { harness, commit, version };
      const at = { runs, out, bare };
      const outcome = runOne(at, { ...config, model }, task, { repeat, setup, current });
      if (repeated(outcome)) return false;
    }
    const result = saved(out, "results", id);
    if (!needsReview(out, id, result)) continue;
    const hidden = hiddenFrom(runs, config.hide);
    const { testMinutes } = config.caps;
    const review = reviewRun({ runs: out, bare, model, hidden, task, testMinutes }, result);
    save(out, "reviews", id, { ...review, commit, version }, { review: true });
    process.stdout.write(`${id}: ${summary(review)}\n`);
    if (repeated(review.outcome)) return false;
  }
  return true;
}

function main() {
  const runs = resolve("eval-runs");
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
  mkdirSync(runs, { recursive: true });
  mirror(config.repo, join(runs, "repo.git"));
  mirror(config.harness, harness);
  const out = join(requests, String(issue.number));
  const freeze = (/** @type {Request} */ data) =>
    write(join(out, "request.json"), `${JSON.stringify(data, null, 2)}\n`);

  if (!request) {
    const commit = git(harness, "rev-parse", "refs/heads/main");
    const version = harnessVersion(harness, commit);
    const { model } = config;
    const last = lastDone(requests);
    if (last?.version === version && last.model === model) {
      const text = `Harness version ${version} is already tested with ${model}: ${last.url}`;
      commentOnce(issue.number, TESTED, text);
      return void close(issue.number);
    }
    const list = config.tasks.map(
      ({ name }) =>
        /** @type {Run} */ ({ task: name, repeat: 1, arm: "current", setup: "current", commit }),
    );
    const about = { setup: /** @type {const} */ ("current"), commit, version, model };
    request = { ...about, url: issue.html_url, runs: list, done: false };
    // Before the comment: what it says is what the test does, also after a crash.
    freeze(request);
  }

  const cost = estimate(requests, request.runs).toFixed(2);
  const { commit, version, model } = request;
  commentOnce(
    issue.number,
    STARTED,
    `Testing the harness of ${commit} (version ${version.slice(0, 7)}) with ${model}: ${request.runs.length} runs, estimated $${cost}.`,
  );
  if (!test(runs, out, config, request)) {
    process.exitCode = 1;
    return;
  }
  freeze({ ...request, done: true });
  close(issue.number);
}

try {
  main();
} catch (error) {
  process.stderr.write(`eval-requests: ${firstLine(error)}\n`);
  process.exitCode = 2;
}
