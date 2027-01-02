// The box that `pnpm eval:requests` runs a session's code in (docs/specs/harness-eval-on-request.md):
// `bwrap` with its own processes, the disk read-only, an empty home folder and only the run's temp
// folder writable. So that code can't read the API key, another process or the user's systemd
// socket. `pnpm eval:harness`, which a person runs with their own login, has no box.
// Node built-ins only.
import { existsSync, lstatSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";

/** Where the listener reads the API key from. No session may read it. */
export const keyFile = () => join(homedir(), ".config/harness-eval/env");

/** @type {{ key: string } | undefined} */
let used;

/** From now on, every program in a run's temp folder runs in the box. `key` is for the sessions' relay. @type {(key?: string) => void} */
export function useBox(key = "") {
  used = { key: key.trim() };
}

/** The key if the box is in use, else nothing. The box itself never gets it. */
export const boxKey = () => used?.key;

/** A folder of the box's own. The code in it may have left a link there, to bind something else. */
function own(/** @type {string} */ parent, /** @type {string} */ name, fresh = false) {
  const path = join(parent, name);
  const kept = !fresh && lstatSync(path, { throwIfNoEntry: false })?.isDirectory();
  if (!kept) rmSync(path, { recursive: true, force: true });
  mkdirSync(path, { recursive: true });
  return path;
}

/** What of the real home folder the box shows: its `PATH` folders, and where the tools really are. */
function tools(/** @type {string} */ home, /** @type {string[]} */ path) {
  const found = new Set(path);
  for (const name of ["node", "pnpm", "claude"]) {
    const at = path.map((dir) => join(dir, name)).find((file) => existsSync(file));
    if (!at) continue;
    const real = realpathSync(at);
    // A script of a package needs the whole package.
    found.add(/^.*\/node_modules\/(@[^/]+\/)?[^/]+/.exec(real)?.[0] ?? real);
  }
  // Never the home folder itself, or anything that holds the key, also through a link.
  const key = join(realpathSync(home), relative(home, keyFile()));
  const secret = [key, existsSync(key) ? realpathSync(key) : key];
  return [...found].filter((dir) => {
    if (!dir.startsWith(`${home}${sep}`) || !existsSync(dir)) return false;
    const real = realpathSync(dir);
    return secret.every((at) => relative(real, at).startsWith(".."));
  });
}

/**
 * What to spawn so that `command` runs in the box. `temps` are the run's temp folders, the
 * outermost first: they are all it can write.
 * @type {(temps: string[], command: string, args: string[], env: NodeJS.ProcessEnv) =>
 *   { command: string, args: string[], env: NodeJS.ProcessEnv }}
 */
export function boxed(temps, command, args, env) {
  const home = resolve(homedir());
  const box = own(/** @type {string} */ (temps[0]), "box");
  const dirs = (env.PATH ?? "").split(delimiter).filter((dir) => isAbsolute(dir));
  // Without a trailing slash or `..`. A missing one, the box's code could make.
  const path = dirs.map((dir) => resolve(dir)).filter((dir) => existsSync(dir));
  const inner = Object.fromEntries(
    Object.entries(env).filter(([k]) => !/^(XDG_\w+|PNPM_HOME|COREPACK_HOME|NVM_DIR)$/.test(k)),
  );
  // Kept between the boxes of a run, so that not every install downloads all packages.
  const [store, pnpmHome] = [join(home, ".eval-pnpm/store"), join(home, ".eval-pnpm/home")];
  // The box's home is writable, and a git config there could name programs to run.
  Object.assign(inner, { GIT_CONFIG_GLOBAL: "/dev/null", PATH: path.join(delimiter) });
  Object.assign(inner, { TMPDIR: "/tmp", PNPM_HOME: pnpmHome });
  Object.assign(inner, { npm_config_store_dir: store, pnpm_config_store_dir: store });
  // `bwrap` makes missing mount points itself, through any link and outside the box: so a folder
  // that others are mounted in starts empty each time.
  const fresh = (/** @type {string} */ name) => own(box, name, true);
  // A later mount covers an earlier one, so the run's folder comes last.
  const flags = [
    // A new session: else the box could type into the terminal that a pass was started from.
    ...["--unshare-pid", "--unshare-ipc", "--new-session", "--die-with-parent"],
    ...["--ro-bind", "/", "/"],
    ...["--dev", "/dev", "--proc", "/proc", "--tmpfs", "/run"],
    // DNS
    ...["--ro-bind-try", "/run/systemd/resolve", "/run/systemd/resolve"],
    ...["--bind", fresh("tmp"), "/tmp", "--bind", fresh("var-tmp"), "/var/tmp"],
    ...["--bind", fresh("home"), home],
    ...["--bind", own(box, "store"), store, "--bind", own(box, "pnpm"), pnpmHome],
    ...tools(home, path).flatMap((dir) => ["--ro-bind", dir, dir]),
    ...temps.flatMap((temp) => ["--bind", temp, temp]),
  ];
  return { command: "bwrap", args: [...flags, "--", command, ...args], env: inner };
}
