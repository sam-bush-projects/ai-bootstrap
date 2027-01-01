// Scenarios of `scripts/eval-requests.mjs`, run as a child with the fakes. See README.md.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { lines, project } from "./project.mjs";
import { makeTaskFile } from "./repo.mjs";
import { makeTemplateRepo } from "./template.mjs";

/** @typedef {import("./gh.mjs").State} State */
/** @typedef {Record<string, unknown> & { task: string }} Saved */

const fakes = import.meta.dirname;
const script = join(fakes, "../../../../../scripts/eval-requests.mjs");
export const MODEL = "claude-test-1";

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
  /** Commits a file on the template's `main`. @type {(path: string) => string} */
  const move = (path) => {
    template.write(path, "moved\n");
    return template.commit("moved");
  };
  const tasks = [task, { ...task, name: "again" }];
  const file = join(root, name, "tasks.json");
  const setModel = (/** @type {string} */ model) => {
    const caps = { usd: 7, minutes: 5, testMinutes: 5 };
    const config = {
      repo: join(root, "repo"),
      harness: template.dir,
      model,
      caps,
      hide: [],
      tasks,
    };
    writeFileSync(file, JSON.stringify(config));
  };
  setModel(MODEL);
  const made = project(root, name, env, file, steps);
  const { work, fake, bin } = made;
  writeFileSync(join(fake, "template"), template.dir);
  const shim = `#!/bin/sh\nexec '${process.execPath}' '${fakes}/gh.mjs' '${fake}' "$@"\n`;
  writeFileSync(join(bin, "gh"), shim, { mode: 0o755 });
  /** @type {State} */
  const start = { login: "maintainer", issues, comments: {} };
  const stateFile = join(fake, "state.json");
  writeFileSync(stateFile, JSON.stringify(start));
  const state = () => /** @type {State} */ (JSON.parse(readFileSync(stateFile, "utf8")));
  const open = (/** @type {number} */ number) => {
    const now = state();
    writeFileSync(stateFile, JSON.stringify({ ...now, issues: [...now.issues, issue(number)] }));
  };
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
  /** One `node scripts/eval-requests.mjs`, and what is there after it. */
  const pass = () => {
    const child = spawn(process.execPath, [script], { cwd: work, env: made.env });
    let [stdout, stderr] = ["", ""];
    child.stdout.on("data", (data) => (stdout += data));
    child.stderr.on("data", (data) => (stderr += data));
    return new Promise((/** @type {(ran: ReturnType<typeof after>) => void} */ resolve) => {
      child.on("close", (status) => resolve(after(status, stdout, stderr)));
    });
  };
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
  return { first, move, pass, open, setModel, earlier };
}

/**
 * Every scenario, run side by side. It never throws for a failing script: the tests judge.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export async function requestScenarios(root, env) {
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
  const make = (
    /** @type {string} */ name,
    /** @type {ReturnType<typeof issue>[]} */ issues,
    /** @type {string[]} */ steps = [],
  ) => scenario(root, env, task, name, issues, steps);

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
    at.setModel("claude-test-2");
    at.open(11);
    const otherModel = await at.pass();
    return { version: at.first, commit, ran, again, unmeasured, otherModel };
  };
  const moving = async () => {
    const at = make("moving", [issue(5)], ["move", "limit", "tinker", "tinker", "tinker"]);
    const stopped = await at.pass();
    return { first: at.first, stopped, ran: await at.pass() };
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

  const [ran, moved, none, five, fewer] = await Promise.all([
    main(),
    moving(),
    idle(),
    estimate("five", "passed"),
    estimate("fewer", "interrupted"),
  ]);
  return { main: ran, moved, none, five, fewer };
}
