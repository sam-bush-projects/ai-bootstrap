// The temp repo and task file for `harness-eval.test.ts`. See README.md.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * A repo with the starting commit, then the merged one, and a task file naming it.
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
  const file = join(root, "tasks.json");
  writeFileSync(file, JSON.stringify({ repo, model: "test-model", tasks: [task] }));
  return file;
}
