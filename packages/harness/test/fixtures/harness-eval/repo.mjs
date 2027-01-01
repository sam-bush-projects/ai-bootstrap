// The temp repo and task file for `harness-eval.test.ts`. See README.md.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * `write`, `git` and `commit` for the repo in `repo`. `commit` returns the new commit's ID.
 * @param {string} repo
 * @param {NodeJS.ProcessEnv} env
 */
export function repoAt(repo, env) {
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
    return git("rev-parse", "HEAD");
  };
  return { write, git, commit };
}

/**
 * A repo with the starting commit, then the merged one, and the task files naming them.
 * @param {string} root
 * @param {string[]} paths files of the starting commit, each holding `start: <path>`
 * @param {NodeJS.ProcessEnv} env
 * @param {string[]} hidden titles of the hidden tests
 * @param {Record<string, string>} [files] more files of the starting commit
 */
export function makeTaskFile(root, paths, env, hidden, files = {}) {
  const repo = join(root, "repo");
  const spec = "docs/specs/demo.md";
  const { write, git, commit } = repoAt(repo, env);

  cpSync(join(import.meta.dirname, "start"), repo, { recursive: true });
  for (const path of paths) write(path, `start: ${path}\n`);
  for (const [path, text] of Object.entries(files)) write(path, text);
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

/** The text above the first heading of `makeCurrentTask`'s `AGENTS.md`. */
export const PRODUCT = "Job-board: people save searches and get alerts about new postings.";

/** Its own harness files, which a `current` copy must not keep. */
export const TASK_HARNESS = [
  ...[".claude/rules/task.md", ".husky/pre-commit", ".github/workflows/task.yml", ".mcp.json"],
  ...["docs/task.md", "app/AGENTS.md", "packages/harness/task.mjs", "packages/retro/task.mjs"],
];

/** Its scripts. `check` and `handoffs` clash with the template's. */
export const TASK_SCRIPTS = {
  check: "prettier --check .",
  handoffs: "echo task",
  test: "vitest run",
};

/**
 * A bare task repo for the `current` setup, with its own `AGENTS.md` and Prettier width.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export function makeCurrentTask(root, env) {
  const repo = join(root, "task");
  mkdirSync(repo, { recursive: true });
  const { write, git, commit } = repoAt(repo, env);
  const spec = "docs/specs/demo.md";
  const sections = ["Status", "Commands", "Architecture map", "Golden slice", "Conventions"];
  const agents = sections.map((name) => `## ${name}\n\ntask ${name}\n`).join("\n");
  write("AGENTS.md", `# AGENTS.md\n\n${PRODUCT}\n\n${agents}`);
  const pkg = { name: "task", private: true, type: "module", scripts: TASK_SCRIPTS };
  const deps = { devDependencies: { zod: "1.0.0" } };
  write("package.json", `${JSON.stringify({ ...pkg, ...deps }, null, 2)}\n`);
  write(".prettierrc.json", '{ "printWidth": 60 }\n');
  write(".gitignore", "node_modules\n");
  write("app/math.mjs", "export const one = 1;\n");
  for (const path of TASK_HARNESS) write(path, path.endsWith(".json") ? "{}\n" : "// task\n");
  write(spec, "---\nstatus: approved\n---\n\n# demo\n");
  git("init", "-q", "-b", "main");
  commit("start");
  write(spec, "---\nstatus: implemented\n---\n\n# demo\n\nAs merged.\n");
  const merged = commit("merged");
  const bare = join(root, "task.git");
  git("clone", "-q", "--bare", repo, bare);
  const task = { name: "demo", merged, spec, slice: 1, hidden: {}, fixtures: [] };
  return { bare, task };
}
