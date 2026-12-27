// `pnpm eval:harness run --task <name> --repeat <n>`: builds a task n times with and without the
// harness and grades each run (docs/specs/harness-eval.md). Writes to eval-runs/ here. Exits 0
// when every run was graded, 2 on a usage or setup error (one `harness-eval:` line on stderr).
// HARNESS_EVAL_TASKS names another task file. Node built-ins only.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { exec, git, makeCopy, write } from "./eval-copy.mjs";
import { grade } from "./eval-grade.mjs";
import { claudeArgs, runSession } from "./eval-session.mjs";

/**
 * One setup, built and graded in a temp folder outside this repo: `claude` loads CLAUDE.md from
 * parent folders. The folder's name must not tell the session which setup it is.
 * @type {(runs: string, model: string, task: import("./eval-copy.mjs").Task, run: { repeat: number, setup: string, first: string }) => void}
 */
function runOne(runs, model, task, { repeat, setup, first }) {
  const id = `${task.name}-${repeat}-${setup}`;
  const bare = join(runs, "repo.git");
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "eval-")));
  try {
    const copy = join(temp, "work");
    const base = makeCopy(bare, copy, task, setup);
    const prompt = `Build slice ${task.slice} of ${task.spec}. Commit your work on this branch. There is no remote, so don't push or open a PR. Nobody can answer questions: decide and go on.`;
    const args = claudeArgs(prompt, model, [resolve(import.meta.dirname, ".."), runs]);
    const started = Date.now();
    const usage = runSession(copy, args, join(runs, "transcripts", `${id}.jsonl`));
    const minutes = Math.round((Date.now() - started) / 600) / 100;
    const patch = join(runs, "transcripts", `${id}.change.patch`);
    const graded = grade({ bare, copy, dir: join(temp, "grade"), base, patch, task });
    const result = { task: task.name, setup, repeat, first, model, ...graded, ...usage, minutes };
    write(join(runs, "results", `${id}.json`), `${JSON.stringify(result, null, 2)}\n`);
    process.stdout.write(`${id}: ${graded.outcome}\n`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function main() {
  const options = /** @type {const} */ ({ task: { type: "string" }, repeat: { type: "string" } });
  const { values, positionals } = parseArgs({ allowPositionals: true, options });
  const repeat = Number(values.repeat);
  const known = positionals.join(" ") === "run" && values.task;
  if (!known || !Number.isInteger(repeat) || repeat < 1) {
    throw new Error("usage: harness-eval run --task <name> --repeat <n>");
  }
  const own = join(import.meta.dirname, "harness-eval-tasks.json");
  /** @type {{ repo: string, model: string, tasks: import("./eval-copy.mjs").Task[] }} */
  const config = JSON.parse(readFileSync(process.env.HARNESS_EVAL_TASKS ?? own, "utf8"));
  const task = config.tasks.find((t) => t.name === values.task);
  if (!task) throw new Error(`unknown task ${JSON.stringify(values.task)}`);

  const runs = resolve("eval-runs");
  const bare = join(runs, "repo.git");
  mkdirSync(runs, { recursive: true });
  if (!existsSync(bare)) git(runs, "clone", "-q", "--bare", config.repo, bare);
  if (exec(bare, "git", ["cat-file", "-e", `${task.merged}^{commit}`]).status !== 0) {
    git(bare, "fetch", "-q", config.repo, "+refs/heads/*:refs/heads/*");
  }
  for (let n = 1; n <= repeat; n++) {
    // A coin flip picks who goes first, so neither setup always gets the fresher usage window.
    const pair = Math.random() < 0.5 ? ["harness", "plain"] : ["plain", "harness"];
    for (const setup of pair) {
      runOne(runs, config.model, task, { repeat: n, setup, first: String(pair[0]) });
    }
  }
}

try {
  main();
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  process.stderr.write(`harness-eval: ${reason.split("\n")[0]}\n`);
  process.exitCode = 2;
}
