// Grades the commit a session left, in a fresh copy in the `plain` layout. Node built-ins only.
import { closeSync, lstatSync, openSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { childEnv, cleared, exec, git, install, isStripped, killStrays } from "./eval-copy.mjs";
import { must, notFull, spawnIn, strip, unlinked, write } from "./eval-copy.mjs";

/** Where grading saves a run's change, and the review reads it. @type {(transcript: string) => string} */
export const patchOf = (transcript) => transcript.replace(/jsonl$/, "change.patch");

/**
 * What is in a file that a run's code could have written: "" for none, and for a link, which it may
 * have aimed at the key. @type {(path: string) => string}
 */
const written = (path) =>
  lstatSync(path, { throwIfNoEntry: false })?.isFile() ? readFileSync(path, "utf8") : "";

/**
 * Runs Vitest in `dir` for at most `minutes`, then kills what it left: a test may never end.
 * @type {(dir: string, args: string[], minutes: number) => void}
 */
function vitest(dir, args, minutes) {
  // To a file: a child that holds a pipe would keep spawnSync waiting.
  const log = `${dir}-vitest.log`;
  write(log, "");
  const out = openSync(log, "w");
  const r = spawnIn(dir, "pnpm", ["exec", "vitest", "run", ...args], {
    env: childEnv(),
    stdio: ["ignore", out, out],
    timeout: Math.round(minutes * 60_000),
    killSignal: "SIGKILL",
  });
  closeSync(out);
  killStrays(dir);
  const late = /** @type {NodeJS.ErrnoException | undefined} */ (r.error)?.code === "ETIMEDOUT";
  if (r.error && !late) throw new Error(`pnpm exec: ${r.error.message}`);
  if (r.status !== 0) notFull(written(log));
}

/** Runs test files; a file that did not load or run counts as a failed test. @type {(dir: string, files: string[], minutes?: number) => { file: string, title: string, status: string }[]} */
export function runTests(dir, files, minutes = 15) {
  if (files.length === 0) return [];
  const report = `${dir}-report.json`;
  rmSync(report, { recursive: true, force: true });
  const json = ["--reporter=json", `--outputFile=${report}`];
  vitest(dir, [...files, ...json], minutes);
  // No report: Vitest did not start or was stopped, so no file ran.
  /** @type {{ testResults: { name: string, status: string, message?: string,
   *   assertionResults: { title: string, status: string, failureMessages?: string[] }[] }[] }} */
  const { testResults } = JSON.parse(written(report) || '{"testResults":[]}');
  // Only what failed: a test may well be about a full disk, and name it in its title.
  const errors = testResults.flatMap((s) => [
    s.message,
    ...s.assertionResults.flatMap((a) => a.failureMessages ?? []),
  ]);
  notFull(errors.join("\n"));
  return files.flatMap((file) => {
    const suites = testResults.filter((s) => relative(dir, s.name) === file);
    if (suites.length === 0) return [{ file, title: "(did not run)", status: "failed" }];
    return suites.flatMap((suite) => {
      const tests = suite.assertionResults.map((a) => ({ file, title: a.title, status: a.status }));
      if (suite.status !== "failed" || tests.some((t) => t.status === "failed")) return tests;
      return [...tests, { file, title: "(did not load)", status: "failed" }];
    });
  });
}

/** @type {(bare: string, rev: string, path?: string) => string[]} */
const filesIn = (bare, rev, path = ".") =>
  git(bare, "ls-tree", "-r", "--name-only", "-z", rev, "--", path).split("\0").filter(Boolean);

/** Writes files as they are in a commit. @type {(bare: string, rev: string, files: string[], dir: string) => void} */
function restore(bare, rev, files, dir) {
  for (const file of files) write(join(dir, file), must(bare, "git", ["show", `${rev}:${file}`]));
}

/**
 * The commit `rev` of the repo `from`, in the new folder `dir`, in the `plain` layout.
 * Not installed. @type {(from: string, dir: string, rev: string, spec: string) => string}
 */
export function layOut(from, dir, rev, spec) {
  cleared(dir);
  // Copies, not hard links: code that runs in `dir` must not change the objects of `from`.
  git(from, "clone", "-q", "--no-checkout", "--no-hardlinks", from, dir);
  git(dir, "checkout", "-q", rev);
  strip(dir, spec);
  return dir;
}

/** How a result names a test. @type {(file: string, title: string) => string} */
const testName = (file, title) => `${file}: ${title}`;

/** @type {(task: import("./eval-copy.mjs").Task) => [file: string, title: string][]} */
const hiddenTitles = (task) =>
  Object.entries(task.hidden).flatMap(([file, titles]) =>
    titles.map((title) => /** @type {[string, string]} */ ([file, title])),
  );

/**
 * Puts the merged slice's hidden tests and fixture folders in `dir` and runs them. A title that
 * did not run counts as failed.
 * @type {(bare: string, dir: string, task: import("./eval-copy.mjs").Task) => { passed: string[], failed: string[] }}
 */
export function hiddenTests(bare, dir, task) {
  for (const folder of task.fixtures) {
    unlinked(join(dir, folder));
    rmSync(join(dir, folder), { recursive: true, force: true });
    restore(bare, task.merged, filesIn(bare, task.merged, folder), dir);
  }
  restore(bare, task.merged, Object.keys(task.hidden), dir);
  const tests = runTests(dir, Object.keys(task.hidden));
  /** @type {{ passed: string[], failed: string[] }} */
  const hidden = { passed: [], failed: [] };
  for (const [file, title] of hiddenTitles(task)) {
    const found = tests.filter((t) => t.file === file && t.title === title);
    const passed = found.length > 0 && found.every((t) => t.status === "passed");
    hidden[passed ? "passed" : "failed"].push(testName(file, title));
  }
  return hidden;
}

/**
 * Installs the run's commit. A failure is the run's only if the registry answers and a second
 * try fails too; then this returns why. Otherwise it throws.
 * @type {(dir: string) => string | undefined}
 */
export function brokenInstall(dir) {
  try {
    return void install(dir, false);
  } catch {
    // Asked from outside the copy, whose own files may be what is broken.
    must(dirname(dir), "pnpm", ["view", "vitest", "version"]);
  }
  try {
    return void install(dir, false);
  } catch (error) {
    notFull(String(error));
    return `install failed: ${String(error).replace(/^.*?pnpm install failed: /, "")}`;
  }
}

/** The result of a run that is not graded; `stop` says why. @type {(stop: { outcome: string, reason: string }) => { outcome: string, reason: string, success: boolean,
 *   hidden: { passed: string[], failed: string[] }, regressions: string[], check: null }} */
export const unscored = (stop) => {
  const hidden = { passed: [], failed: [] };
  return { ...stop, success: false, hidden, regressions: [], check: null };
};

/**
 * `copy` is where the session worked, `base` its one commit, `dir` where to make the fresh copy.
 * `diff` makes the change the review reads, when it is not all of `base..head`.
 * @param {{ bare: string, copy: string, dir: string, base: string, patch: string,
 *   task: import("./eval-copy.mjs").Task, diff?: (head: string) => Buffer }} run
 */
export function grade({ bare, copy, dir, base, patch, task, diff }) {
  const own = git(copy, "rev-parse", "HEAD");
  // job-alerts tells agents to work in a worktree, so the commit can be on another branch.
  const head = own === base ? git(copy, "rev-list", "-1", "--topo-order", "--branches") : own;
  if (head === base) {
    return unscored({ outcome: "stopped early", reason: "no commit" });
  }
  write(patch, diff?.(head) ?? must(copy, "git", ["diff", "--binary", "--no-renames", base, head]));
  layOut(copy, dir, head, task.spec);

  // The starting commit's own tests.
  const before = `${task.merged}~1`;
  const tested = /^(?!.*\.(int\.test|e2e)\.).*\.test\.[cm]?[jt]sx?$/;
  const start = filesIn(bare, before).filter((f) => tested.test(f) && !isStripped(f, task.spec));
  const reason = brokenInstall(dir);
  if (reason) {
    const hidden = { passed: [], failed: hiddenTitles(task).map((t) => testName(...t)) };
    const regressions = start.map((file) => testName(file, "(did not run)"));
    return { outcome: "failed", reason, success: false, hidden, regressions, check: "failed" };
  }
  const check = exec(dir, "pnpm", ["check"]).status === 0 ? "passed" : "failed";

  // As they were: editing one can't hide a regression.
  restore(bare, before, start, dir);
  const broken = runTests(dir, start).filter((t) => t.status === "failed");
  const regressions = broken.map((t) => testName(t.file, t.title));

  const hidden = hiddenTests(bare, dir, task);
  const success = hidden.failed.length === 0;
  return { outcome: success ? "passed" : "failed", success, hidden, regressions, check };
}
