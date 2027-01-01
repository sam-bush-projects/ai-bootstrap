// The repo copy one eval run works in (docs/specs/harness-eval.md). Node built-ins only.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

/** @typedef {{ name: string, merged: string, spec: string, slice: number,
 *   hidden: Record<string, string[]>, fixtures: string[] }} Task */

export const SETUPS = ["harness", "plain"];

/** An outcome with no score: the next command repeats it. @type {(outcome: string) => boolean} */
export const repeated = (outcome) => outcome === "interrupted" || outcome === "leaked";

/** A saved result or review, if there is one. @type {(runs: string, folder: string, id: string) => any} */
export const saved = (runs, folder, id) => {
  const path = join(runs, folder, `${id}.json`);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
};

/** What `plain` leaves out. The task's spec is the one doc that stays. */
const HARNESS =
  /^(README\.md|\.mcp\.json)$|^(\.claude|\.husky|\.github|docs|packages\/(harness|retro))\/|(^|\/)(AGENTS|CLAUDE)\.md$/;

/** What every child process gets. A list of what may pass, so no token or login reaches one. */
const PASS =
  /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_\w+|TZ|TERM|TMPDIR|XDG_\w+|NVM_DIR|PNPM_HOME|COREPACK_HOME|(HTTPS?|NO)_PROXY|(https?|no)_proxy|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE)$/;
export const childEnv = () =>
  Object.fromEntries(Object.entries(process.env).filter(([k]) => PASS.test(k)));

/**
 * Runs `use` with a new temp folder outside this repo, then removes it. `claude` loads CLAUDE.md
 * from parent folders, and the folder's name must not tell a session which setup it is.
 * @template T
 * @param {(temp: string) => T} use
 */
export function withTemp(use) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "eval-")));
  try {
    return use(temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** Kills what still runs in `dir`, so nothing a session left running reaches the grading. Needs /proc. @type {(dir: string) => void} */
export function killStrays(dir) {
  const pids = existsSync("/proc") ? readdirSync("/proc").filter((p) => /^\d+$/.test(p)) : [];
  for (const pid of pids.map(Number)) {
    try {
      const cwd = readlinkSync(`/proc/${pid}/cwd`);
      if (pid !== process.pid && `${cwd}/`.startsWith(`${dir}/`)) process.kill(pid, "SIGKILL");
    } catch {
      // Gone already, or another user's.
    }
  }
}

const FULL = /ENOSPC|EDQUOT|no space left on device|disk quota exceeded/i;

/** Throws if `text` shows a full disk or quota: that is the machine's failure, never the run's. @type {(text: string) => void} */
export function notFull(text) {
  const found = FULL.exec(text);
  if (found) throw new Error(`disk full: ${found[0]}`);
}

/** Runs a program; throws if it could not run, or failed for lack of space. @type {(cwd: string, command: string, args: string[], env?: NodeJS.ProcessEnv) => import("node:child_process").SpawnSyncReturns<Buffer>} */
export function exec(cwd, command, args, env = childEnv()) {
  const r = spawnSync(command, args, { cwd, env, maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error(`${command} ${args[0]}: ${r.error.message}`);
  if (r.status !== 0) notFull(`${r.stdout}${r.stderr}`);
  return r;
}

/** Like `exec`, but a non-zero exit throws too. Returns stdout. @type {(...a: Parameters<typeof exec>) => Buffer} */
export function must(cwd, command, args, env) {
  const r = exec(cwd, command, args, env);
  if (r.status === 0) return r.stdout;
  const last = `${r.stdout}${r.stderr}`.trim().split("\n").at(-1);
  throw new Error(`${command} ${args[0]} failed: ${last || `exit ${r.status}`}`);
}

/** @type {(cwd: string, ...args: string[]) => string} */
export const git = (cwd, ...args) => must(cwd, "git", args).toString().trim();

/** Writes a file, making its folders. @type {(path: string, data: string | Buffer) => void} */
export function write(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

/** True for a path, relative to the repo root, that `plain` does not have. @type {(path: string, spec: string) => boolean} */
export const isStripped = (path, spec) => path !== spec && HARNESS.test(path);

/** Removes what `plain` leaves out, and the folders that empties. @type {(root: string, spec: string, at?: string) => void} */
export function strip(root, spec, at = "") {
  for (const entry of readdirSync(join(root, at), { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const path = at ? `${at}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      strip(root, spec, path);
      if (readdirSync(join(root, path)).length === 0) rmdirSync(join(root, path));
    } else if (isStripped(path, spec)) rmSync(join(root, path));
  }
}

/** `hooks` lets the project's `prepare` script install its git hooks. @type {(dir: string, hooks: boolean) => void} */
export function install(dir, hooks) {
  const env = hooks ? childEnv() : { ...childEnv(), HUSKY: "0" };
  must(dir, "pnpm", ["install", "--no-frozen-lockfile"], env);
}

/**
 * The starting commit as a new one-commit repo in `dir`, with the merged spec. Returns its ID.
 * `add` puts more files in `dir` and returns their paths, to format once Prettier is installed.
 * @type {(bare: string, dir: string, task: Task, setup: string, add?: (dir: string) => string[]) => string}
 */
export function makeCopy(bare, dir, task, setup, add) {
  const format = git(bare, "rev-parse", "--show-object-format");
  git(bare, "clone", "-q", "--no-checkout", bare, dir);
  git(dir, "checkout", "-q", `${task.merged}~1`);
  rmSync(join(dir, ".git"), { recursive: true });
  if (setup === "plain") strip(dir, task.spec);
  const spec = git(bare, "show", `${task.merged}:${task.spec}`);
  write(join(dir, task.spec), `${spec.replace(/^(status:[ \t]*)[\w-]+/m, "$1approved")}\n`);
  rmSync(join(dir, "docs/handoffs", basename(task.spec)), { force: true });

  git(dir, "init", "-q", "-b", `slice-${task.slice}`, `--object-format=${format}`);
  git(dir, "config", "user.name", "eval");
  git(dir, "config", "user.email", "eval@example.invalid");
  git(dir, "config", "commit.gpgsign", "false");
  const added = add?.(dir);
  // Before the install, so tracked files that .gitignore matches are kept and nothing new is.
  git(dir, "add", "-A", "-f");
  install(dir, setup === "harness");
  if (added) must(dir, "pnpm", ["exec", "prettier", "--write", "--ignore-unknown", ...added]);
  git(dir, "add", "-A");
  git(dir, "-c", "core.hooksPath=/dev/null", "commit", "-qm", "chore: start");
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  return git(dir, "rev-parse", "HEAD");
}
