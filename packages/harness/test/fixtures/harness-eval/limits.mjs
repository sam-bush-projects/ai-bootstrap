// Scenarios of what stops a request: the budget, restarts, a closed issue and a second pass. See
// README.md.
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { lines } from "./project.mjs";
import { byHand, issue, maker, MIN, MODEL } from "./requests.mjs";

/** @typedef {ReturnType<ReturnType<typeof maker>>} Scenario */

/** The 15th of the month `months` from now. */
const mid = (/** @type {number} */ months) => {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth() + months, 15).getTime();
};

/** One pass after the other, each `minutes` after now. @type {(at: Scenario, minutes: number[]) => Promise<Awaited<ReturnType<Scenario["pass"]>>[]>} */
async function passes(at, minutes) {
  const ran = [];
  for (const m of minutes) ran.push(await at.pass(m * MIN));
  return ran;
}

/** Starts a pass and waits until its first session holds, or the pass has ended. */
async function held(/** @type {Scenario} */ at) {
  const started = at.start();
  let ended = false;
  void started.done.then(() => (ended = true));
  const mark = join(at.fake, "waiting");
  while (!existsSync(mark) && !ended) await new Promise((resolve) => setTimeout(resolve, 50));
  return { ...started, pid: existsSync(mark) ? Number(lines(mark)[0]) : undefined };
}

/**
 * Every scenario, run side by side. It never throws for a failing script: the tests judge.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export async function limitScenarios(root, env) {
  const make = maker(root, env);
  const one = (/** @type {string} */ name, /** @type {string[]} */ steps = []) =>
    make(name, [issue(5)], steps);

  /** What this month and the last one already spent, and what is allowed. The estimate is $8. */
  const start = (
    /** @type {string} */ name,
    /** @type {number | undefined} */ budgetUsd,
    /** @type {number} */ spent,
  ) => {
    const at = make(name, [issue(1, { state: "closed" }), issue(5)], ["limit"]);
    at.set({ budgetUsd });
    at.transcript(`1/transcripts/demo-1-current-${mid(0)}.jsonl`, spent);
    at.transcript(`1/transcripts/demo-1-current-${mid(-1)}.jsonl`, 50);
    return passes(at, [0, 31]);
  };

  /** The budget fits the estimate, and one task uses most of it. The comment fails once. */
  const out = async () => {
    const at = one("out", ["dear", "dear", "limit"]);
    at.set({ budgetUsd: 8 });
    at.edit((state) => (state.failResult = "before"));
    const failed = await at.pass();
    const next = mid(1) - Date.now();
    const ran = await at.pass(next);
    at.open(6);
    return { failed, ran, again: await at.pass(next) };
  };

  /** The first run uses the whole budget, so nothing is left for its review. */
  const noReview = () => {
    const at = one("no-review", ["whole", "tinker", "tinker", "tinker"]);
    at.set({ budgetUsd: 8 });
    return at.pass();
  };

  /** Four sessions with no cost figure, next to an unfinished request that only has to post. */
  const noFigure = () => {
    const at = make("no-figure", [issue(1, { state: "closed" }), issue(5)]);
    const commit = at.move(".claude/rules/a.md");
    const time = Date.now();
    byHand(
      at,
      5,
      commit,
      time,
      { runs: [MODEL] },
      {
        demo: [2, 0, 0, [], 2.1, 0.4, 10],
        again: [2, 0, 0, [], 1, 0.25, 8],
      },
    );
    const none = (/** @type {string} */ id, n = 0) =>
      at.transcript(`1/transcripts/${id}-${time + n}.jsonl`, null);
    const capped = { task: "demo", outcome: "stopped early", reason: "time cap", costUsd: null };
    const run = { ...capped, setup: "current", transcript: none("demo-1-current") };
    at.earlier("1/results/demo-1-current.json", run);
    const review = { ...capped, transcript: none("demo-1-current-review") };
    at.earlier("1/reviews/demo-1-current.json", review);
    const crashed = none("again-1-current", 1);
    const record = { outcome: "interrupted", reason: "claude gave no result event: exit 1" };
    const line = JSON.stringify({ ...record, setup: "current", transcript: crashed });
    writeFileSync(join(dirname(dirname(crashed)), "unscored.jsonl"), `${line}\n`);
    // No record at all: the pass that ran it was killed.
    none("again-1-current", 2);
    return at.pass();
  };

  /** A usage limit in the second task's run, then a pass too early and one late enough. */
  const wait = () =>
    passes(one("wait", ["tinker", "tinker", "limit", "tinker", "tinker"]), [0, 29, 31]);

  const every31 = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => i * 31);
  const crashes = () => passes(one("crashes", ["crash", "crash", "crash", "tinker"]), every31(5));
  const full = () => passes(one("full", ["full", "full", "full", "tinker"]), every31(5));
  /** A limit and a login error between two crashes, and a finished session before the next two. */
  const mixed = () => {
    const steps = ["crash", "limit", "login", "crash", "tinker", "crash", "crash"];
    return passes(one("mixed", [...steps, "tinker", "tinker", "tinker"]), every31(7));
  };
  const silent = () =>
    passes(one("silent", ["limit", "limit", "limit", "limit"]), [0, 23 * 60, 25 * 60, 26 * 60]);
  const closed = () => passes(one("closed", ["close", "tinker", "tinker", "tinker"]), [0, 31]);

  /** A second pass while the first is in its first session. */
  const busy = async () => {
    const at = one("busy", ["wait", "tinker", "tinker", "tinker"]);
    const first = await held(at);
    const calls = () => lines(join(at.fake, "gh.jsonl")).length;
    const before = calls();
    const second = await at.pass();
    const asked = calls() - before;
    writeFileSync(join(at.fake, "go"), "");
    return { second, asked, first: await first.done };
  };
  /** A pass killed in a session leaves nothing that stops a later one. */
  const killed = async () => {
    const at = one("killed", ["wait", "tinker", "tinker", "tinker", "tinker"]);
    // The killed pass can't remove its temp folder: keep it inside the test's.
    Object.assign(at.env, { TMPDIR: at.fake });
    const first = await held(at);
    first.child.kill("SIGKILL");
    // The fake session outlives its pass.
    if (first.pid) process.kill(first.pid, "SIGKILL");
    await first.done;
    return at.pass(31 * MIN);
  };

  const [
    short,
    exact,
    unset,
    ranOut,
    unreviewed,
    figures,
    waited,
    crashed,
    filled,
    both,
    quiet,
    shut,
    two,
    dead,
  ] = await Promise.all([
    // 9.2 - 1.2 is just under 8 in floating point: it fits in cents.
    start("short", 9.2, 1.21),
    start("exact", 9.2, 1.2),
    start("unset", undefined, 0),
    out(),
    noReview(),
    noFigure(),
    wait(),
    crashes(),
    full(),
    mixed(),
    silent(),
    closed(),
    busy(),
    killed(),
  ]);
  return {
    ...{ short, exact, unset, out: ranOut, noFigure: figures, wait: waited, crashes: crashed },
    ...{ full: filled, mixed: both, silent: quiet, closed: shut, busy: two, killed: dead },
    noReview: unreviewed,
  };
}
