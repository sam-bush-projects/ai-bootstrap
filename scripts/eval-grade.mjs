// Grades the commit a session left, in a fresh copy in the `plain` layout. Node built-ins only.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { exec, git, install, isStripped, must, strip, write } from "./eval-copy.mjs";

/** Runs test files; a file that did not load or run counts as a failed test. @type {(dir: string, files: string[]) => { file: string, title: string, status: string }[]} */
function runTests(dir, files) {
  if (files.length === 0) return [];
  const report = `${dir}-report.json`;
  rmSync(report, { force: true });
  const json = ["--reporter=json", `--outputFile=${report}`];
  const r = exec(dir, "pnpm", ["exec", "vitest", "run", ...files, ...json]);
  if (!existsSync(report)) {
    throw new Error(`vitest wrote no report: ${String(r.stderr).trim().split("\n").at(-1)}`);
  }
  /** @type {{ testResults: { name: string, status: string,
   *   assertionResults: { title: string, status: string }[] }[] }} */
  const { testResults } = JSON.parse(readFileSync(report, "utf8"));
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
 * `copy` is where the session worked, `base` its one commit, `dir` where to make the fresh copy.
 * @param {{ bare: string, copy: string, dir: string, base: string, patch: string,
 *   task: import("./eval-copy.mjs").Task }} run
 */
export function grade({ bare, copy, dir, base, patch, task }) {
  const own = git(copy, "rev-parse", "HEAD");
  // job-alerts tells agents to work in a worktree, so the commit can be on another branch.
  const head = own === base ? git(copy, "rev-list", "-1", "--topo-order", "--branches") : own;
  /** @type {{ passed: string[], failed: string[] }} */
  const hidden = { passed: [], failed: [] };
  if (head === base) {
    const stopped = { outcome: "stopped early", reason: "no commit", success: false };
    return { ...stopped, hidden, regressions: [], check: null };
  }
  write(patch, must(copy, "git", ["diff", "--binary", base, head]));
  git(copy, "clone", "-q", copy, dir);
  git(dir, "checkout", "-q", head);
  strip(dir, task.spec);
  install(dir, false);
  const check = exec(dir, "pnpm", ["check"]).status === 0 ? "passed" : "failed";

  // The starting commit's own tests, as they were: editing one can't hide a regression.
  const before = `${task.merged}~1`;
  const tested = /^(?!.*\.(int\.test|e2e)\.).*\.test\.[cm]?[jt]sx?$/;
  const start = filesIn(bare, before).filter((f) => tested.test(f) && !isStripped(f, task.spec));
  restore(bare, before, start, dir);
  const broken = runTests(dir, start).filter((t) => t.status === "failed");
  const regressions = broken.map((t) => `${t.file}: ${t.title}`);

  for (const folder of task.fixtures) {
    rmSync(join(dir, folder), { recursive: true, force: true });
    restore(bare, task.merged, filesIn(bare, task.merged, folder), dir);
  }
  restore(bare, task.merged, Object.keys(task.hidden), dir);
  const tests = runTests(dir, Object.keys(task.hidden));
  for (const [file, titles] of Object.entries(task.hidden)) {
    for (const title of titles) {
      const found = tests.filter((t) => t.file === file && t.title === title);
      const passed = found.length > 0 && found.every((t) => t.status === "passed");
      hidden[passed ? "passed" : "failed"].push(`${file}: ${title}`);
    }
  }
  const success = hidden.failed.length === 0;
  return { outcome: success ? "passed" : "failed", success, hidden, regressions, check };
}
