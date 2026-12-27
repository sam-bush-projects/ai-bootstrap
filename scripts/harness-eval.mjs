// `pnpm eval:harness run [--task <name>] [--repeat <n>]`: builds each task n times with and
// without the harness and grades each run that has no score yet (docs/specs/harness-eval.md).
// `check [--task <name>]` proves the tasks. Writes to eval-runs/ here. Exits 0 when every run is
// scored or every task valid; 1 for an interrupted or leaked run or a task that failed `check`; 2
// on any other error (one `harness-eval:` line on stderr). HARNESS_EVAL_TASKS names another task file.
// Node built-ins only.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkTask } from "./eval-check.mjs";
import { exec, git, killStrays, makeCopy, withTemp, write } from "./eval-copy.mjs";
import { grade, unscored } from "./eval-grade.mjs";
import { claudeArgs, runSession } from "./eval-session.mjs";

/** @typedef {import("./eval-copy.mjs").Task} Task */
/** @typedef {{ repo: string, model: string, caps: { usd: number, minutes: number },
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

/**
 * One setup, built and, unless the session says why not, graded.
 * @type {(runs: string, config: Config, task: Task, run: { repeat: number, setup: string, first: string }) => string}
 */
function runOne(runs, { model, caps, hide }, task, { repeat, setup, first }) {
  const id = `${task.name}-${repeat}-${setup}`;
  const bare = join(runs, "repo.git");
  return withTemp((temp) => {
    const copy = join(temp, "work");
    const base = makeCopy(bare, copy, task, setup);
    const prompt = `Build slice ${task.slice} of ${task.spec}. Commit your work on this branch. There is no remote, so don't push or open a PR. Nobody can answer questions: decide and go on.`;
    const hidden = [resolve(import.meta.dirname, ".."), runs, ...hide.flatMap(hiddenFolders)];
    const args = claudeArgs(prompt, model, hidden, caps.usd);
    const started = Date.now();
    // Named by its start, so a repeat keeps the transcript of the run it replaces.
    const transcript = join(runs, "transcripts", `${id}-${started}.jsonl`);
    const { stop, ...usage } = runSession(copy, args, transcript, caps.minutes);
    const minutes = Math.round((Date.now() - started) / 600) / 100;
    killStrays(temp);
    const patch = transcript.replace(/jsonl$/, "change.patch");
    const graded = stop
      ? unscored(stop)
      : grade({ bare, copy, dir: join(temp, "grade"), base, patch, task });
    const about = { task: task.name, setup, repeat, first, model, transcript };
    const result = { ...about, ...graded, ...usage, minutes };
    write(join(runs, "results", `${id}.json`), `${JSON.stringify(result, null, 2)}\n`);
    // The next `run` replaces that result; the report has to list this one too.
    if (repeated(result.outcome)) {
      appendFileSync(join(runs, "unscored.jsonl"), `${JSON.stringify(result)}\n`);
    }
    process.stdout.write(`${id}: ${graded.outcome}\n`);
    return graded.outcome;
  });
}

/** An outcome with no score: the next `run` repeats it. @type {(outcome: string) => boolean} */
const repeated = (outcome) => outcome === "interrupted" || outcome === "leaked";

/**
 * The runs of one task that have no score. False when one was interrupted: stop there.
 * @type {(runs: string, config: Config, task: Task, repeats: number) => boolean}
 */
function runTask(runs, config, task, repeats) {
  for (let repeat = 1; repeat <= repeats; repeat++) {
    const old = ["harness", "plain"].map((setup) => {
      const path = join(runs, "results", `${task.name}-${repeat}-${setup}.json`);
      return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
    });
    // A coin flip picks who goes first, so neither setup always gets the fresher usage window.
    const first = old.find(Boolean)?.first ?? (Math.random() < 0.5 ? "harness" : "plain");
    for (const setup of first === "harness" ? ["harness", "plain"] : ["plain", "harness"]) {
      const done = old[setup === "harness" ? 0 : 1]?.outcome;
      if (done && !repeated(done)) continue;
      const outcome = runOne(runs, config, task, { repeat, setup, first });
      if (repeated(outcome)) process.exitCode = 1;
      if (outcome === "interrupted") return false;
    }
  }
  return true;
}

/** @type {(error: unknown) => string} */
const firstLine = (error) =>
  String(error instanceof Error ? error.message : error).split("\n")[0] ?? "";

function main() {
  const options = /** @type {const} */ ({ task: { type: "string" }, repeat: { type: "string" } });
  const { values, positionals } = parseArgs({ allowPositionals: true, options });
  const command = positionals.join(" ");
  const repeats = Number(values.repeat ?? 3);
  const known = command === "run" || (command === "check" && !values.repeat);
  if (!known || !Number.isInteger(repeats) || repeats < 1) {
    throw new Error("usage: harness-eval check|run [--task <name>] [--repeat <n>, run only]");
  }
  const own = join(import.meta.dirname, "harness-eval-tasks.json");
  /** @type {Config} */
  const config = JSON.parse(readFileSync(process.env.HARNESS_EVAL_TASKS ?? own, "utf8"));
  const tasks = config.tasks.filter((t) => t.name === (values.task ?? t.name));
  if (tasks.length === 0) throw new Error(`unknown task ${JSON.stringify(values.task)}`);

  const runs = resolve("eval-runs");
  const bare = join(runs, "repo.git");
  mkdirSync(runs, { recursive: true });
  if (!existsSync(bare)) git(runs, "clone", "-q", "--bare", config.repo, bare);
  if (tasks.some((t) => exec(bare, "git", ["cat-file", "-e", `${t.merged}^{commit}`]).status)) {
    git(bare, "fetch", "-q", config.repo, "+refs/heads/*:refs/heads/*");
  }
  for (const task of tasks) {
    if (command === "run") {
      if (!runTask(runs, config, task, repeats)) return;
      continue;
    }
    let reason;
    try {
      reason = checkTask(bare, task);
    } catch (error) {
      reason = firstLine(error);
    }
    if (reason) process.exitCode = 1;
    process.stdout.write(reason ? `fail ${task.name}: ${reason}\n` : `ok ${task.name}\n`);
  }
}

try {
  main();
} catch (error) {
  process.stderr.write(`harness-eval: ${firstLine(error)}\n`);
  process.exitCode = 2;
}
