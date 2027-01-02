// The repo copy one eval run works in (docs/specs/harness-eval.md). Node built-ins only.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import { boxed, boxKey } from "./eval-box.mjs";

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

/** The temp folders in use, the outermost first. @type {string[]} */
const temps = [];
const tempOf = (/** @type {string} */ path) => temps.find((t) => `${path}/`.startsWith(`${t}/`));

/**
 * Runs `use` with a new temp folder outside this repo, then removes it. `claude` loads CLAUDE.md
 * from parent folders, and the folder's name must not tell a session which setup it is.
 * @template T
 * @param {(temp: string) => T} use
 */
export function withTemp(use) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "eval-")));
  temps.push(temp);
  try {
    return use(temp);
  } finally {
    temps.pop();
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

const PROXY = join(import.meta.dirname, "eval-proxy.mjs");

/**
 * `spawnSync` in `cwd`: in the box, if there is one and `cwd` is in a run's temp folder. With a
 * `key`, through `eval-proxy.mjs`, which alone gets it.
 * @type {(cwd: string, command: string, args: string[], options: import("node:child_process").SpawnSyncOptions & { env: NodeJS.ProcessEnv }, key?: string) =>
 *   import("node:child_process").SpawnSyncReturns<Buffer>}
 */
export function spawnIn(cwd, command, args, options, key) {
  const inside = boxKey() !== undefined && tempOf(cwd) !== undefined;
  let to = inside ? boxed(temps, command, args, options.env) : { command, args, env: options.env };
  if (key !== undefined) {
    const env = { ...to.env, ANTHROPIC_API_KEY: key };
    to = { command: process.execPath, args: [PROXY, to.command, ...to.args], env };
  }
  const r = spawnSync(to.command, to.args, { ...options, cwd, env: to.env });
  return /** @type {import("node:child_process").SpawnSyncReturns<Buffer>} */ (r);
}

/** Why no box starts here, if none does. @type {() => string | undefined} */
export function boxFailure() {
  return withTemp((temp) => {
    // A box in the box: Claude Code's sandbox is one too, and AppArmor can refuse only that.
    const flags = ["--unshare-pid", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc"];
    const r = spawnIn(temp, "bwrap", [...flags, "--", "true"], { env: childEnv() });
    if (r.status === 0) return undefined;
    return r.error?.message ?? (String(r.stderr).trim().split("\n")[0] || `exit ${r.status}`);
  });
}

/** Runs a program; throws if it could not run, or failed for lack of space. @type {(cwd: string, command: string, args: string[], env?: NodeJS.ProcessEnv) => import("node:child_process").SpawnSyncReturns<Buffer>} */
export function exec(cwd, command, args, env = childEnv()) {
  const r = spawnIn(cwd, command, args, { env, maxBuffer: 256 * 1024 * 1024 });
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

/**
 * Before the script writes or removes `path` in a run's temp folder: a parent folder that the run
 * made a link out of it, or a file, becomes a real folder. Outside a temp folder, does nothing.
 * @type {(path: string) => boolean} True for a path in a temp folder.
 */
export function unlinked(path) {
  const temp = tempOf(path);
  if (!temp) return false;
  let at = temp;
  for (const part of relative(temp, dirname(path)).split(sep).filter(Boolean)) {
    at = join(at, part);
    const found = lstatSync(at, { throwIfNoEntry: false });
    if (!found || found.isDirectory()) continue;
    // `existsSync` first: a link may lead nowhere.
    const folder = found.isSymbolicLink() && existsSync(at) && statSync(at).isDirectory();
    if (folder && tempOf(realpathSync(at))) continue;
    rmSync(at);
    mkdirSync(at);
  }
  return true;
}

/**
 * Before a folder is made at `path` in a run's temp folder: removes what a run left there, so that
 * nothing is made or stripped where a link leads. True for a path in a temp folder.
 * @type {(path: string) => boolean}
 */
export function cleared(path) {
  const own = unlinked(path);
  if (own) rmSync(path, { recursive: true, force: true });
  return own;
}

/** Writes a file, making its folders. In a run's temp folder it follows no link out of it. @type {(path: string, data: string | Buffer) => void} */
export function write(path, data) {
  const own = cleared(path);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data, { flag: own ? "wx" : "w" });
}

/** True for a path, relative to the repo root, that `plain` does not have. @type {(path: string, spec: string) => boolean} */
export const isStripped = (path, spec) => path !== spec && HARNESS.test(path);

/** Removes what `plain` leaves out, and the folders that empties. @type {(root: string, spec: string, at?: string) => void} */
export function strip(root, spec, at = "") {
  if (!at && tempOf(root) && !tempOf(realpathSync(root))) throw new Error(`a link out: ${root}`);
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
  cleared(dir);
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
