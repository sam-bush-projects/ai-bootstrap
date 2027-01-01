// The temp repo and task file for `harness-eval.test.ts`. See README.md.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * A repo with the starting commit, then the merged one, and the task files naming them.
 * @param {string} root
 * @param {string[]} paths files of the starting commit, each holding `start: <path>`
 * @param {NodeJS.ProcessEnv} env
 * @param {string[]} hidden titles of the hidden tests
 */
export function makeTaskFile(root, paths, env, hidden) {
  const repo = join(root, "repo");
  const spec = "docs/specs/demo.md";
  /** @type {(path: string, text: string) => void} */
  const write = (path, text) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  /** @type {(...args: string[]) => string} */
  const git = (...args) => execFileSync("git", args, { cwd: repo, env, encoding: "utf8" }).trim();
  const commit = (/** @type {string} */ message) => {
    git("add", "-A");
    const id = ["-c", "user.name=t", "-c", "user.email=t@example.invalid"];
    git(...id, "-c", "commit.gpgsign=false", "commit", "-qm", message);
  };

  cpSync(join(import.meta.dirname, "start"), repo, { recursive: true });
  for (const path of paths) write(path, `start: ${path}\n`);
  write(".gitignore", "node_modules\n");
  write(spec, "---\nstatus: approved\n---\n\n# demo\n");
  git("init", "-q", "-b", "main");
  commit("start");
  cpSync(join(import.meta.dirname, "merged"), repo, { recursive: true });
  write(spec, "---\nstatus: implemented\n---\n\n# demo\n\nAs merged.\n");
  commit("merged");

  const task = {
    name: "demo",
    merged: git("rev-parse", "HEAD"),
    spec,
    slice: 1,
    hidden: { "app/math.test.mjs": hidden },
    fixtures: ["app/cases"],
  };
  // The same slice on a start whose `pnpm check` fails only where the harness files are.
  git("switch", "-q", "-c", "red", "HEAD~1");
  write(".claude/lint.mjs", "// LINT-ERROR\n");
  commit("red start");
  git("checkout", "-q", "main", "--", "app", spec);
  commit("red merged");
  const red = { ...task, name: "red-check", merged: git("rev-parse", "HEAD") };
  // And one whose check fails only where they are gone.
  git("switch", "-q", "-c", "needy", "HEAD~2");
  write("app/needy.mjs", "// NEEDS-HARNESS\n");
  commit("needy start");
  git("checkout", "-q", "main", "--", "app", spec);
  commit("needy merged");
  const needy = { ...task, name: "needy-check", merged: git("rev-parse", "HEAD") };
  git("switch", "-q", "main");

  const titled = (/** @type {string} */ name, /** @type {string[]} */ titles) => ({
    ...task,
    name,
    hidden: { "app/math.test.mjs": titles },
  });
  for (const name of ["one", "two"]) mkdirSync(join(root, "old", name), { recursive: true });
  const file = (
    /** @type {string} */ name,
    /** @type {object[]} */ tasks,
    minutes = 5,
    testMinutes = 5,
  ) => {
    const path = join(root, name);
    const caps = { usd: 7, minutes, testMinutes };
    const hide = ["~/job-alerts", "~/.claude/projects", join(root, "old/*")];
    writeFileSync(path, JSON.stringify({ repo, model: "test-model", caps, hide, tasks }));
    return path;
  };
  const bad = [
    titled("passes-before", ["adds two numbers"]),
    titled("fails-after", ["AC-2: triples a number"]),
    red,
    needy,
  ];
  return {
    one: file("tasks.json", [task]),
    timed: file("timed.json", [task], 0.15),
    endless: file("endless.json", [task], 5, 0.2),
    two: file("two.json", [task, { ...task, name: "again" }]),
    bad: file("bad.json", [...bad, task]),
  };
}
