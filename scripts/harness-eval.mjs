// `pnpm eval:harness run [--task <name>] [--repeat <n>]`: builds each task n times with and
// without the harness and grades each run that has no score yet (docs/specs/harness-eval.md).
// `review [--task <name>] [--repeat <n>]` has a fresh session look for bugs in each finished run
// that has no review yet. `check [--task <name>]` proves the tasks. Writes to eval-runs/ here.
// `report` writes docs/evals/<date>-pilot.md from them, or names the missing runs and reviews.
// Exits 0 when every run is scored, every finished run reviewed or every task valid; 1 for an
// interrupted or leaked session, a task that failed `check` or a report with a gap; 2 on any
// other error, a full disk included (one `harness-eval:` line on stderr). HARNESS_EVAL_TASKS
// names another task file.
// Node built-ins only.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { keyFile } from "./eval-box.mjs";
import { checkTask } from "./eval-check.mjs";
import { makeCurrent, plainPatch } from "./eval-current.mjs";
import { exec, git, killStrays, makeCopy, notFull, withTemp, write } from "./eval-copy.mjs";
import { repeated, saved, SETUPS } from "./eval-copy.mjs";
import { grade, patchOf, unscored } from "./eval-grade.mjs";
import { report } from "./eval-report.mjs";
import { reviewRun, summary } from "./eval-review.mjs";
import { claudeArgs, runSession } from "./eval-session.mjs";

/** @typedef {import("./eval-copy.mjs").Task} Task */
/** @typedef {{ repo: string, model: string,
 *   caps: { usd: number, minutes: number, testMinutes?: number },
 *   hide: string[], tasks: Task[] }} Config */

/**
 * The folders one `hide` entry names. `<dir>/*` is what `dir` holds now, so a session can still
 * read what it adds there: Claude Code saves long tool output in ~/.claude/projects.
 * @type {(entry: string) => string[]}
 */
function hiddenFolders(entry) {
  const own = process.env.CLAUDE_CONFIG_DIR;
  // A moved ~/.claude is hidden as well as the usual one, which may hold older sessions.
  if (own && entry.startsWith("~/.claude/")) {
    return [entry.replace("~/.claude", own), entry.replace("~", homedir())].flatMap(hiddenFolders);
  }
  const path = entry.replace(/^~(?=\/|$)/, homedir());
  if (!path.endsWith("/*")) return [path];
  const dir = path.slice(0, -2);
  return existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)) : [];
}

/** What no session may read: this repo and every run hold the answers. @type {(runs: string, hide: string[]) => string[]} */
export const hiddenFrom = (runs, hide) => [
  resolve(import.meta.dirname, ".."),
  runs,
  dirname(keyFile()),
  ...hide.flatMap(hiddenFolders),
];

/**
 * Writes a result or a review. The next command replaces one that has no score, so that one also
 * gets a line in unscored.jsonl, which the report lists.
 * @type {(runs: string, folder: string, id: string, result: { outcome: string }, mark?: object) => void}
 */
export function save(runs, folder, id, result, mark) {
  write(join(runs, folder, `${id}.json`), `${JSON.stringify(result, null, 2)}\n`);
  if (!repeated(result.outcome)) return;
  appendFileSync(join(runs, "unscored.jsonl"), `${JSON.stringify({ ...result, ...mark })}\n`);
}

/**
 * One setup, built and, unless the session says why not, graded. `runs` is hidden from the session,
 * `out` gets the result, `bare` holds the task's commits. `current` says which harness that setup has.
 * @param {{ runs: string, out: string, bare: string }} at
 * @param {Pick<Config, "model" | "caps" | "hide">} config
 * @param {Task} task
 * @param {{ repeat: number, setup: string, first?: string,
 *   current?: { harness: string, commit: string, version: string } }} run
 */
export function runOne({ runs, out, bare }, { model, caps, hide }, task, run) {
  const { repeat, setup, first, current } = run;
  const id = `${task.name}-${repeat}-${setup}`;
  return withTemp((temp) => {
    const copy = join(temp, "work");
    const base = current
      ? makeCurrent(bare, current.harness, copy, task, current.commit)
      : makeCopy(bare, copy, task, setup);
    const prompt = `Build slice ${task.slice} of ${task.spec}. Commit your work on this branch. There is no remote, so don't push or open a PR. Nobody can answer questions: decide and go on.`;
    const args = claudeArgs(prompt, model, hiddenFrom(runs, hide), caps.usd);
    // Named by its start, so a repeat keeps the transcript of the run it replaces.
    const transcript = join(out, "transcripts", `${id}-${Date.now()}.jsonl`);
    const { stop, ...usage } = runSession(copy, args, transcript, caps.minutes);
    killStrays(temp);
    const patch = patchOf(transcript);
    const diff =
      current &&
      ((/** @type {string} */ head) => plainPatch({ bare, copy, task, ...current }, base, head));
    const graded = stop
      ? unscored(stop)
      : grade({ bare, copy, dir: join(temp, "grade"), base, patch, task, diff });
    const about = { task: task.name, setup, repeat, first, model, transcript };
    const harness = current && { commit: current.commit, version: current.version };
    save(out, "results", id, { ...about, ...harness, ...graded, ...usage });
    process.stdout.write(`${id}: ${graded.outcome}\n`);
    return graded.outcome;
  });
}

/**
 * The runs of one task that have no score. False when one was interrupted: stop there.
 * @type {(runs: string, config: Config, task: Task, repeats: number) => boolean}
 */
function runTask(runs, config, task, repeats) {
  for (let repeat = 1; repeat <= repeats; repeat++) {
    const old = SETUPS.map((setup) => saved(runs, "results", `${task.name}-${repeat}-${setup}`));
    // A coin flip picks who goes first, so neither setup always gets the fresher usage window.
    const first = old.find(Boolean)?.first ?? (Math.random() < 0.5 ? "harness" : "plain");
    for (const setup of first === "harness" ? SETUPS : SETUPS.toReversed()) {
      const done = old[setup === "harness" ? 0 : 1]?.outcome;
      if (done && !repeated(done)) continue;
      const at = { runs, out: runs, bare: join(runs, "repo.git") };
      const outcome = runOne(at, config, task, { repeat, setup, first });
      if (repeated(outcome)) process.exitCode = 1;
      if (outcome === "interrupted") return false;
    }
  }
  return true;
}

/** True if the run of `result` left a change that has no review yet. @type {(runs: string, id: string, result: { outcome: string, transcript: string } | undefined) => boolean} */
export function needsReview(runs, id, result) {
  // Only a graded run left a change to review.
  if (result?.outcome !== "passed" && result?.outcome !== "failed") return false;
  const old = saved(runs, "reviews", id);
  // A run that was repeated has a new transcript, and needs a new review.
  return old?.run !== basename(result.transcript) || repeated(old.outcome);
}

/**
 * The finished runs of one task that have no review. False when one was interrupted: stop there.
 * @type {(runs: string, config: Config, task: Task, repeats: number) => boolean}
 */
function reviewTask(runs, { model, hide, caps }, task, repeats) {
  for (let repeat = 1; repeat <= repeats; repeat++) {
    for (const setup of SETUPS) {
      const id = `${task.name}-${repeat}-${setup}`;
      const result = saved(runs, "results", id);
      if (!result) process.stdout.write(`${id}: no finished run\n`);
      if (!needsReview(runs, id, result)) continue;
      const hidden = hiddenFrom(runs, hide);
      const at = { runs, model, hidden, task, testMinutes: caps.testMinutes };
      const review = reviewRun(at, result);
      save(runs, "reviews", id, review, { review: true });
      process.stdout.write(`${id}: ${summary(review)}\n`);
      if (repeated(review.outcome)) process.exitCode = 1;
      if (review.outcome === "interrupted") return false;
    }
  }
  return true;
}

/** The task file: `HARNESS_EVAL_TASKS`, or the one next to this script. @type {() => any} */
export function readConfig() {
  const own = join(import.meta.dirname, "harness-eval-tasks.json");
  return JSON.parse(readFileSync(process.env.HARNESS_EVAL_TASKS ?? own, "utf8"));
}

/** @type {(error: unknown) => string} */
export const firstLine = (error) =>
  String(error instanceof Error ? error.message : error).split("\n")[0] ?? "";

function main() {
  const options = /** @type {const} */ ({ task: { type: "string" }, repeat: { type: "string" } });
  const { values, positionals } = parseArgs({ allowPositionals: true, options });
  const command = positionals.join(" ");
  const repeats = Number(values.repeat ?? 3);
  const loop = command === "run" ? runTask : command === "review" ? reviewTask : undefined;
  const known =
    loop !== undefined ||
    (command === "check" && !values.repeat) ||
    (command === "report" && !values.repeat && !values.task);
  if (!known || !Number.isInteger(repeats) || repeats < 1) {
    throw new Error(
      "usage: harness-eval check|run|review|report [--task <name>, not report] [--repeat <n>, run or review]",
    );
  }
  /** @type {Config} */
  const config = readConfig();
  const tasks = config.tasks.filter((t) => t.name === (values.task ?? t.name));
  if (tasks.length === 0) throw new Error(`unknown task ${JSON.stringify(values.task)}`);

  const runs = resolve("eval-runs");
  if (command === "report") {
    const names = tasks.map((t) => t.name);
    return report(runs, names);
  }
  const bare = join(runs, "repo.git");
  mkdirSync(runs, { recursive: true });
  if (!existsSync(bare)) git(runs, "clone", "-q", "--bare", config.repo, bare);
  if (tasks.some((t) => exec(bare, "git", ["cat-file", "-e", `${t.merged}^{commit}`]).status)) {
    git(bare, "fetch", "-q", config.repo, "+refs/heads/*:refs/heads/*");
  }
  for (const task of tasks) {
    if (loop) {
      if (!loop(runs, config, task, repeats)) return;
      continue;
    }
    let reason;
    try {
      reason = checkTask(bare, task);
    } catch (error) {
      reason = firstLine(error);
      notFull(reason);
    }
    if (reason) process.exitCode = 1;
    process.stdout.write(reason ? `fail ${task.name}: ${reason}\n` : `ok ${task.name}\n`);
  }
}

// `eval-requests.mjs` imports this file for `runOne`.
if (import.meta.main) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`harness-eval: ${firstLine(error)}\n`);
    process.exitCode = 2;
  }
}
