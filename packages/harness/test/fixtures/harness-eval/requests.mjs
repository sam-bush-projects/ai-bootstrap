// Scenarios of `scripts/eval-requests.mjs`, run as a child with the fakes. See README.md.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { lines, project } from "./project.mjs";
import { makeTaskFile } from "./repo.mjs";
import { makeTemplateRepo } from "./template.mjs";

/** @typedef {import("./gh.mjs").State} State */
/** @typedef {Record<string, unknown> & { task: string }} Saved */

const fakes = import.meta.dirname;
const script = join(fakes, "../../../../../scripts/eval-requests.mjs");
export const MODEL = "claude-test-1";
export const MIN = 60_000;

/** An issue of the fake GitHub. A higher number is a newer one. @param {number} number */
export const issue = (number, more = {}) => ({
  number,
  title: "Eval: main",
  state: "open",
  labels: [{ name: "eval-request" }],
  created_at: `2027-01-01T00:00:${String(number).padStart(2, "0")}Z`,
  html_url: `https://github.com/acme/ai-bootstrap/issues/${number}`,
  ...more,
});

/**
 * One folder with its own template repo, task file of two tasks, issues and fakes.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 * @param {Record<string, unknown>} task
 * @param {string} name
 * @param {ReturnType<typeof issue>[]} issues
 * @param {string[]} steps what the fake claude does, one per session
 */
function scenario(root, env, task, name, issues, steps) {
  const template = makeTemplateRepo(join(root, name), "template", env);
  const first = template.commit("v1");
  /** Commits a file on the template's `main`. @type {(path: string, message?: string) => string} */
  const move = (path, message = "moved") => {
    template.write(path, `${message}\n`);
    return template.commit(message);
  };
  const tasks = [task, { ...task, name: "again" }];
  const file = join(root, name, "tasks.json");
  const config = {
    repo: join(root, "repo"),
    harness: template.dir,
    model: MODEL,
    caps: { usd: 7, minutes: 5, testMinutes: 5 },
    budgetUsd: 90,
    hide: [],
    tasks,
  };
  /** Rewrites the task file with `changes`. An `undefined` value drops the key. */
  const set = (/** @type {Record<string, unknown>} */ changes = {}) =>
    writeFileSync(file, JSON.stringify(Object.assign(config, changes)));
  set();
  const made = project(root, name, env, file, steps);
  const { work, fake, bin } = made;
  writeFileSync(join(fake, "template"), template.dir);
  const shim = `#!/bin/sh\nexec '${process.execPath}' '${fakes}/gh.mjs' '${fake}' "$@"\n`;
  writeFileSync(join(bin, "gh"), shim, { mode: 0o755 });
  /** @type {State} */
  const empty = { login: "maintainer", issues, comments: {} };
  const stateFile = join(fake, "state.json");
  writeFileSync(stateFile, JSON.stringify(empty));
  const state = () => /** @type {State} */ (JSON.parse(readFileSync(stateFile, "utf8")));
  const edit = (/** @type {(now: State) => void} */ change) => {
    const now = state();
    change(now);
    writeFileSync(stateFile, JSON.stringify(now));
  };
  const open = (/** @type {number} */ number) => edit((now) => now.issues.push(issue(number)));
  const requests = join(work, "eval-runs/requests");
  /** @type {(folder: string) => Saved[]} */
  const saved = (folder) => {
    const dir = join(requests, folder);
    const names = existsSync(dir) ? readdirSync(dir).sort() : [];
    const all = names.map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
    return all.sort((a, b) => a.task.localeCompare(b.task));
  };
  /** Writes a file of an earlier request, by hand. @type {(path: string, data: object) => void} */
  const earlier = (path, data) => {
    mkdirSync(dirname(join(requests, path)), { recursive: true });
    writeFileSync(join(requests, path), `${JSON.stringify(data, null, 2)}\n`);
  };
  /** A transcript of an earlier session, with what it cost. @type {(path: string, usd: number | null) => string} */
  const transcript = (path, usd) => {
    mkdirSync(dirname(join(requests, path)), { recursive: true });
    const result = { type: "result", subtype: "success", total_cost_usd: usd };
    writeFileSync(join(requests, path), usd === null ? "" : `${JSON.stringify(result)}\n`);
    return join(requests, path);
  };
  /** What a request froze. @type {(number: number) => Record<string, any>} */
  const request = (number) => {
    const path = join(requests, `${number}/request.json`);
    // Empty when no pass saved one: the tests judge.
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  };
  /**
   * Starts one `node scripts/eval-requests.mjs`, its clock `later` milliseconds ahead and moving 1 ms per look,
   * `Math.random` returning `flips` in turn. `done` has what is there after it.
   * @param {number} [later]
   * @param {number[]} [flips]
   */
  const start = (later = 0, flips = undefined) => {
    // One millisecond per look: how long a fake session takes must not decide a verdict.
    const clock = `const D = Date; let t = D.now() + ${later};
      globalThis.Date = class extends D {
        constructor(...a) { super(...(a.length ? a : [t++])); }
        static now() { return t++; }
      };`;
    const coin = `const v = ${JSON.stringify(flips)}; let i = 0;
      Math.random = () => v[i++ % v.length];`;
    const preload = [clock, ...(flips ? [coin] : [])].flatMap((code) => [
      "--import",
      `data:text/javascript,${encodeURIComponent(code)}`,
    ]);
    const args = [...preload, script];
    const child = spawn(process.execPath, args, { cwd: work, env: made.env });
    let [stdout, stderr] = ["", ""];
    child.stdout.on("data", (data) => (stdout += data));
    child.stderr.on("data", (data) => (stderr += data));
    /** @type {Promise<ReturnType<typeof after>>} */
    const done = new Promise((resolve) => {
      child.on("close", (status) => resolve(after(status, stdout, stderr)));
    });
    return { child, done };
  };
  const pass = (later = 0, /** @type {number[] | undefined} */ flips = undefined) =>
    start(later, flips).done;
  /** @type {(status: number | null, stdout: string, stderr: string) => { status: number | null,
   *   stdout: string, detail: string, sessions: { review: boolean, dir: string }[], state: State,
   *   results: (issue: number) => Saved[], reviews: (issue: number) => Saved[] }} */
  const after = (status, stdout, stderr) => {
    const sessions = lines(join(fake, "log.jsonl")).map((line, i) => ({
      review: /** @type {string[]} */ (JSON.parse(line).argv).includes("--json-schema"),
      dir: join(fake, `snap-${i}`),
    }));
    // Read now: a later pass may add to these folders.
    const now = new Map();
    for (const number of existsSync(requests) ? readdirSync(requests) : []) {
      for (const kind of ["results", "reviews"]) {
        now.set(`${number}/${kind}`, saved(`${number}/${kind}`));
      }
    }
    return {
      status,
      stdout,
      detail: `status ${status}\n${stdout}${stderr}`,
      sessions,
      state: state(),
      results: (number) => now.get(`${number}/results`) ?? [],
      reviews: (number) => now.get(`${number}/reviews`) ?? [],
    };
  };
  const paths = { fake, env: made.env };
  const more = { template, request };
  return { ...paths, ...more, first, move, start, pass, open, edit, set, earlier, transcript };
}

/** What one task did: hidden tests passed and failed, regressions, each bug's `confirmed`, cost of
 * the run and of its review, minutes. With no cost, the time cap stopped the run.
 * @typedef {[number, number, number, boolean[], number | null, number, number]} Did */
/** @type {Record<string, Did>} */
const EARLIER = {
  demo: [2, 0, 0, [], 3, 0.5, 10],
  again: [0, 2, 2, [true], 1.5, 0.25, 8],
};
/** @type {Record<string, Did>} */
const LATER = {
  demo: [1, 1, 1, [true, false], 2.1, 0.4, 12.5],
  again: [2, 0, 0, [], 1, 0.25, 7.25],
};
/** The extra run: figures that would show in any total or row that counted them. @type {Did} */
const PASSED_AGAIN = [2, 0, 0, [], 9, 0.5, 99];
/** @typedef {{ before: { runs: string[], reviews: string[] }, now: { runs: string[], reviews?: string[] } }} Models */

/**
 * One request's folder as the pass saves it. Issue 5 is still unfinished, the others are done.
 * @param {ReturnType<typeof scenario>} at
 * @param {number} number
 * @param {string} commit
 * @param {number} time of its sessions
 * @param {{ runs: string[], reviews?: string[] }} models
 * @param {Record<string, Did>} tasks
 * @param {string} [finished]
 * @param {{ tasks: Record<string, Did>, time: number }} [extra] runs that were done once more
 */
export function byHand(at, number, commit, time, models, tasks, finished, extra) {
  const about = { setup: "current", commit, version: commit, model: MODEL };
  const all = [
    ...Object.entries(tasks).map((entry) => ({ entry, repeat: 1, at: time })),
    ...Object.entries(extra?.tasks ?? {}).map((entry) => ({ entry, repeat: 2, at: extra?.time })),
  ];
  const runs = all.map(({ entry: [task], repeat }) => ({
    ...{ task, repeat, arm: "current", setup: "current", commit },
    ...(repeat > 1 ? { extra: true } : {}),
  }));
  const done = number !== 5;
  const url = `${issue(number).html_url}${done ? "#issuecomment-100" : ""}`;
  at.earlier(`${number}/request.json`, { ...about, url, runs, done, finished });
  for (const { entry, repeat, at: time } of all) {
    writeRun(at, number, about, repeat, entry, Number(time), models);
  }
}

/**
 * One run of `task` as the pass saves it, with its transcripts, and with its review if graded.
 * @param {ReturnType<typeof scenario>} at
 * @param {number} number
 * @param {{ setup: string, commit?: string, version?: string, model: string }} about
 * @param {number} repeat
 * @param {[string, Did]} entry
 * @param {number} time
 * @param {{ runs: string[], reviews?: string[] }} models
 */
export function writeRun(at, number, about, repeat, [task, did], time, models) {
  const [passed, failed, regressions, bugs, cost, reviewCost, minutes] = did;
  const id = `${task}-${repeat}-${about.setup}`;
  const ran = at.transcript(`${number}/transcripts/${id}-${time}.jsonl`, cost);
  const names = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => `t${i}`);
  if (cost === null) {
    const stop = { outcome: "stopped early", reason: "time cap", regressions: [] };
    const empty = { hidden: { passed: [], failed: [] }, costUsd: null, minutes };
    const ids = { task, repeat, models: [], transcript: ran };
    at.earlier(`${number}/results/${id}.json`, { ...about, ...ids, ...stop, ...empty });
    return;
  }
  at.earlier(`${number}/results/${id}.json`, {
    ...{ ...about, task, repeat, models: models.runs, transcript: ran },
    outcome: failed ? "failed" : "passed",
    hidden: { passed: names(passed), failed: names(failed) },
    regressions: names(regressions),
    ...{ check: "passed", costUsd: cost, minutes },
  });
  at.earlier(`${number}/reviews/${id}.json`, {
    ...{ ...about, task, repeat, models: models.reviews ?? models.runs },
    ...{ run: basename(ran), outcome: "reviewed", costUsd: reviewCost },
    transcript: at.transcript(`${number}/transcripts/${id}-review-${time}.jsonl`, reviewCost),
    bugs: bugs.map((confirmed, i) => ({ title: `bug ${i}`, confirmed })),
  });
}

/**
 * The task repo that every scenario in `root` shares, and what makes one scenario.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export function maker(root, env) {
  mkdirSync(root, { recursive: true });
  // The harness commands sit next to the dependencies, so a patch of one has them as context.
  const manifest = {
    name: "task",
    scripts: { check: "x" },
    devDependencies: { zod: "1.0.0" },
  };
  const files = { "package.json": `${JSON.stringify(manifest, null, 2)}\n` };
  const hidden = ["AC-2: doubles a number", "AC-2: doubles every saved case"];
  const made = makeTaskFile(root, [], env, hidden, files);
  const [task] = JSON.parse(readFileSync(made.one, "utf8")).tasks;
  return (
    /** @type {string} */ name,
    /** @type {ReturnType<typeof issue>[]} */ issues,
    /** @type {string[]} */ steps = [],
  ) => scenario(root, env, task, name, issues, steps);
}

/**
 * Every scenario, run side by side. It never throws for a failing script: the tests judge.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export async function requestScenarios(root, env) {
  const make = maker(root, env);

  // Two tasks: a run and a review each.
  const four = ["tinker", "tinker", "tinker", "tinker"];
  const main = async () => {
    const pr = issue(3, { pull_request: {} });
    const unlabelled = issue(4, { labels: [] });
    const at = make("main", [pr, unlabelled, issue(5), issue(9)], [...four, "limit"]);
    const commit = at.move("docs/specs/other.md");
    const ran = await at.pass();
    const again = await at.pass();
    at.move("docs/specs/other2.md");
    at.move("docs/retros/a.md");
    at.open(10);
    const unmeasured = await at.pass();
    at.set({ model: "claude-test-2" });
    at.open(11);
    const otherModel = await at.pass();
    return { version: at.first, commit, ran, again, unmeasured, otherModel };
  };
  const moving = async () => {
    const at = make("moving", [issue(5)], ["move", "limit", "tinker", "tinker", "tinker"]);
    const stopped = await at.pass();
    return { first: at.first, stopped, ran: await at.pass(31 * MIN) };
  };
  const idle = async () => {
    const closed = issue(6, { state: "closed" });
    const at = make("idle", [issue(4, { labels: [] }), closed]);
    at.move(".claude/rules/a.md");
    return at.pass();
  };
  /** Earlier runs cost $3 to $7, each review $1. The last of five may be unfinished. */
  const estimate = async (/** @type {string} */ name, /** @type {string} */ last) => {
    const at = make(name, [issue(1, { state: "closed" }), issue(5)], ["limit"]);
    const old = "0".repeat(40);
    const about = { setup: "current", commit: old, version: old, model: MODEL, repeat: 1 };
    at.earlier("1/request.json", { ...about, runs: [], done: true });
    for (const [i, cost] of [3, 4, 5, 6, 7].entries()) {
      const outcome = i === 4 ? last : "passed";
      const run = { ...about, task: `t${i}`, outcome, costUsd: outcome === "passed" ? cost : null };
      at.earlier(`1/results/t${i}-1-current.json`, run);
      if (outcome !== "passed") continue;
      const review = { ...about, task: `t${i}`, outcome: "reviewed", costUsd: 1, bugs: [] };
      at.earlier(`1/reviews/t${i}-1-current.json`, review);
    }
    return at.pass();
  };

  /** Both sides of a comparison, by hand: the pass has no session left to start, only to post. */
  const compare = async (/** @type {string} */ name, /** @type {Models} */ models) => {
    const at = make(name, [issue(1, { state: "closed" }), issue(5)]);
    const rule = ".claude/rules/a.md";
    const before = at.move(rule, "feat: before (#10)");
    at.move(rule, "feat: one (#12)");
    const now = at.move(rule, "feat: two (#13)");
    at.move(rule, "feat: after (#14)");
    const today = new Date();
    const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 15).getTime();
    byHand(at, 1, before, lastMonth, models.before, EARLIER);
    // `demo` passed before and fails now: in a comparison it was already run once more, and passed.
    // Its transcripts are last month's, so the month's spend does not count them.
    const again = { tasks: { demo: PASSED_AGAIN }, time: lastMonth + 1 };
    const extra = name === "compare" ? again : undefined;
    byHand(at, 5, now, today.getTime(), models.now, LATER, undefined, extra);
    // A session that was paid for and saved no result.
    at.transcript(`1/transcripts/demo-1-current-${today.getTime()}.jsonl`, 6);
    return { before, now, ran: await at.pass() };
  };
  /** Issue 1 finished after issue 2, and lacks a task. A run of issue 5 was stopped. */
  const gaps = async () => {
    const closed = { state: "closed" };
    const at = make("gaps", [issue(1, closed), issue(2, closed), issue(5)]);
    const commits = ["a", "b", "c"].map((name) => at.move(".claude/rules/a.md", name));
    const [older = "", newer = "", now = ""] = commits;
    const [time, models] = [Date.now(), { runs: ["claude-opus-5-6"] }];
    const { demo, again } = LATER;
    if (!demo || !again) throw new Error("two tasks");
    byHand(at, 2, older, time, models, EARLIER, "2026-11-05T12:00:00.000Z");
    byHand(at, 1, newer, time, models, { demo }, "2026-11-09T12:00:00.000Z");
    byHand(at, 5, now, time, models, { demo: [0, 0, 0, [], null, 0, 180], again });
    return at.pass();
  };
  /** The POST of the result fails once, before or after GitHub has the comment. */
  const once = async () => {
    const [after, before] = /** @type {const} */ (["after", "before"]).map((when) => {
      const at = make(`once-${when}`, [issue(5)], four);
      at.edit((state) => (state.failResult = when));
      return at;
    });
    if (!after || !before) throw new Error("two scenarios");
    const [failedAfter, failedBefore] = await Promise.all([after.pass(), before.pass()]);
    // A stranger's copy of the result, with whatever marker it hides.
    const body = failedAfter.state.comments[5]?.at(-1)?.body ?? "";
    const user = { login: "stranger" };
    before.edit((state) => {
      (state.comments[5] ??= []).push({ id: 1, body, html_url: "", user });
    });
    const [ranAfter, ranBefore] = await Promise.all([after.pass(), before.pass()]);
    after.open(6);
    return {
      after: { failed: failedAfter, ran: ranAfter, next: await after.pass() },
      before: { failed: failedBefore, ran: ranBefore },
    };
  };

  const [opus, sonnet] = ["claude-opus-5-6", "claude-sonnet-5-6"];
  const haiku = "claude-haiku-4-5-20251001";
  // Sonnet only before and Haiku only now: Opus, which both used, is the same.
  const same = { before: { runs: [opus], reviews: [sonnet] }, now: { runs: [opus, haiku] } };
  // Sonnet has another version, which only the earlier side's reviews show.
  const other = {
    before: { runs: [opus], reviews: ["claude-sonnet-5-5"] },
    now: { runs: [opus, sonnet] },
  };
  const [ran, moved, none, five, fewer, compared, differ, posted, gappy] = await Promise.all([
    main(),
    moving(),
    idle(),
    estimate("five", "passed"),
    estimate("fewer", "interrupted"),
    compare("compare", same),
    compare("differ", other),
    once(),
    gaps(),
  ]);
  return { main: ran, moved, none, five, fewer, compared, differ, once: posted, gaps: gappy };
}
