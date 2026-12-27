// `pnpm eval:harness run --task <name> --repeat <n>`: builds a task n times with and without the
// harness and grades each run (docs/specs/harness-eval.md). `check [--task <name>]` proves the
// tasks. Writes to eval-runs/ here. Exits 0 when every run was graded or every task is valid, 1 for
// a task that failed `check`, 2 on any other error (one `harness-eval:` line on stderr).
// HARNESS_EVAL_TASKS names another task file. Node built-ins only.
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkTask } from "./eval-check.mjs";
import { exec, git, makeCopy, withTemp, write } from "./eval-copy.mjs";
import { grade } from "./eval-grade.mjs";
import { claudeArgs, runSession } from "./eval-session.mjs";

/** @typedef {import("./eval-copy.mjs").Task} Task */
/** @typedef {{ repo: string, model: string, hide: string[], tasks: Task[] }} Config */

/**
 * The folders one `hide` entry names. `<dir>/*` is what `dir` holds now, so a session can still
 * read what it adds there: Claude Code saves long tool output in ~/.claude/projects.
 * @type {(entry: string) => string[]}
 */
function hiddenFolders(entry) {
  const path = entry.replace(/^~(?=\/|$)/, homedir());
  if (!path.endsWith("/*")) return [path];
  const dir = path.slice(0, -2);
  return existsSync(dir) ? readdirSync(dir).map((name) => join(dir, name)) : [];
}

/**
 * One setup, built and graded.
 * @type {(runs: string, config: Config, task: Task, run: { repeat: number, setup: string, first: string }) => void}
 */
function runOne(runs, { model, hide }, task, { repeat, setup, first }) {
  const id = `${task.name}-${repeat}-${setup}`;
  const bare = join(runs, "repo.git");
  withTemp((temp) => {
    const copy = join(temp, "work");
    const base = makeCopy(bare, copy, task, setup);
    const prompt = `Build slice ${task.slice} of ${task.spec}. Commit your work on this branch. There is no remote, so don't push or open a PR. Nobody can answer questions: decide and go on.`;
    const hidden = [resolve(import.meta.dirname, ".."), runs, ...hide.flatMap(hiddenFolders)];
    const args = claudeArgs(prompt, model, hidden);
    const started = Date.now();
    const usage = runSession(copy, args, join(runs, "transcripts", `${id}.jsonl`));
    const minutes = Math.round((Date.now() - started) / 600) / 100;
    const patch = join(runs, "transcripts", `${id}.change.patch`);
    const graded = grade({ bare, copy, dir: join(temp, "grade"), base, patch, task });
    const result = { task: task.name, setup, repeat, first, model, ...graded, ...usage, minutes };
    write(join(runs, "results", `${id}.json`), `${JSON.stringify(result, null, 2)}\n`);
    process.stdout.write(`${id}: ${graded.outcome}\n`);
  });
}

/** @type {(error: unknown) => string} */
const firstLine = (error) =>
  String(error instanceof Error ? error.message : error).split("\n")[0] ?? "";

function main() {
  const options = /** @type {const} */ ({ task: { type: "string" }, repeat: { type: "string" } });
  const { values, positionals } = parseArgs({ allowPositionals: true, options });
  const command = positionals.join(" ");
  const repeat = Number(values.repeat ?? (command === "check" ? 1 : NaN));
  const known = command === "check" ? !values.repeat : command === "run" && values.task;
  if (!known || !Number.isInteger(repeat) || repeat < 1) {
    throw new Error("usage: harness-eval check [--task <name>] | run --task <name> --repeat <n>");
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
      for (let n = 1; n <= repeat; n++) {
        // A coin flip picks who goes first, so neither setup always gets the fresher usage window.
        const pair = Math.random() < 0.5 ? ["harness", "plain"] : ["plain", "harness"];
        for (const setup of pair) {
          runOne(runs, config, task, { repeat: n, setup, first: String(pair[0]) });
        }
      }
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
