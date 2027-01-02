// Scenarios of the listener: `--install`, the API key, the box the sessions run in, links a run
// leaves. See README.md.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { lines } from "./project.mjs";
import { issue, maker, MIN } from "./requests.mjs";

/** @typedef {ReturnType<ReturnType<typeof maker>>} Scenario */

const scripts = join(import.meta.dirname, "../../../../../scripts");
export const KEY = "test-key-0451";
const UNITS = ["harness-eval.service", "harness-eval.timer"];

/** Every file under `dir`, links left out, as one text. @type {(dir: string) => string} */
const textIn = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .map((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return textIn(path);
      return entry.isFile() ? fs.readFileSync(path, "latin1") : "";
    })
    .join("\n");

/**
 * A clone of the scripts, at a path with a space and a `%`, a HOME and a fake `systemctl`.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
function installs(root, env) {
  const [clone, home, bin, bare] = ["my 100% clone", "home", "bin", "git-only"].map((name) =>
    join(root, name),
  );
  if (!clone || !home || !bin || !bare) throw new Error("four folders");
  for (const dir of [home, bin, bare]) fs.mkdirSync(dir, { recursive: true });
  fs.cpSync(scripts, join(clone, "scripts"), { recursive: true });
  const git = (/** @type {string[]} */ ...args) => {
    const who = ["-c", "user.name=t", "-c", "user.email=t@example.invalid"];
    const all = [...who, "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args];
    const ran = spawnSync("git", all, { cwd: clone, env, encoding: "utf8" });
    if (ran.status !== 0) throw new Error(ran.stderr);
  };
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "start");
  const log = join(root, "systemctl.log");
  const noBus = join(root, "no-bus");
  const systemctl = `#!/bin/sh
echo "$*" >> '${log}'
if [ -e '${noBus}' ]; then echo 'Failed to connect to bus: No medium found' >&2; exit 1; fi
`;
  fs.writeFileSync(join(bin, "systemctl"), systemctl, { mode: 0o755 });
  // A run that takes the flag for a pass reaches no real GitHub.
  fs.writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const found = spawnSync("sh", ["-c", "command -v git"], { env, encoding: "utf8" });
  fs.symlinkSync(found.stdout.trim(), join(bare, "git"));
  const modules = join(clone, "node_modules/.bin");
  const path = [modules, bin, process.env.PATH].join(delimiter);
  /** @type {NodeJS.ProcessEnv} */
  const own = { ...env, HOME: home, PATH: path, ANTHROPIC_API_KEY: KEY };
  delete own.XDG_CONFIG_HOME;
  const units = join(home, ".config/systemd/user");
  const keyFile = join(home, ".config/harness-eval/env");

  /** One `--install` or `--uninstall`, and what is there after it. */
  const run = (/** @type {string} */ flag, /** @type {NodeJS.ProcessEnv} */ more = {}) => {
    fs.rmSync(log, { force: true });
    const args = [join(clone, "scripts/eval-requests.mjs"), flag];
    const options = {
      cwd: clone,
      env: { ...own, ...more },
      encoding: /** @type {const} */ ("utf8"),
    };
    const ran = spawnSync(process.execPath, args, options);
    const files = UNITS.map((name) => join(units, name)).filter((file) => fs.existsSync(file));
    return {
      status: ran.status,
      stderr: ran.stderr,
      said: `${ran.stdout}${ran.stderr}`,
      calls: lines(log),
      units: Object.fromEntries(
        files.map((f) => [f.slice(units.length + 1), fs.readFileSync(f, "utf8")]),
      ),
      changed: files.map((file) => fs.statSync(file).mtimeMs),
    };
  };
  fs.writeFileSync(noBus, "");
  const failing = run("--install");
  fs.rmSync(noBus);
  const missing = run("--install", { PATH: bare });
  git("switch", "-q", "-c", "other");
  const branch = run("--install");
  git("switch", "-q", "main");
  const first = run("--install");
  fs.mkdirSync(dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, "ANTHROPIC_API_KEY=test-key-in-file\n");
  const past = new Date(2026, 0, 1);
  for (const name of Object.keys(first.units)) fs.utimesSync(join(units, name), past, past);
  const again = run("--install");
  const removed = run("--uninstall");
  return {
    clone,
    keyFile,
    modules,
    past: past.getTime(),
    failing,
    missing,
    branch,
    first,
    again,
    removed,
  };
}

/**
 * Every scenario, run side by side. It never throws for a failing script: the tests judge.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export async function listenerScenarios(root, env) {
  const make = maker(root, env);
  const one = (/** @type {string} */ name, /** @type {string[]} */ steps = []) =>
    make(name, [issue(5)], steps);
  const twice = async (/** @type {Scenario} */ at) => [await at.pass(), await at.pass()];

  /** No key, or an empty one. */
  const noKey = (/** @type {string} */ name, /** @type {string | undefined} */ value) => {
    const at = one(name);
    if (value === undefined) delete at.env.ANTHROPIC_API_KEY;
    else at.env.ANTHROPIC_API_KEY = value;
    return twice(at);
  };
  const noBox = () => {
    const at = one("no-box");
    fs.writeFileSync(join(at.fake, "no-box"), "");
    return twice(at);
  };
  /** The first session hits a limit, and the key is gone when the next pass comes. */
  const keyGone = async () => {
    const at = one("key-gone", ["limit"]);
    const failed = await at.pass();
    delete at.env.ANTHROPIC_API_KEY;
    return { failed, ran: await at.pass(31 * MIN) };
  };

  /** A whole request, with what the fakes saw of its box and its key. */
  const boxed = async (
    /** @type {string} */ name,
    /** @type {string} */ title,
    /** @type {string[]} */ steps,
  ) => {
    const at = make(name, [issue(5, { title })], steps);
    const [tmp, home] = [join(at.fake, "tmp"), join(at.fake, "../home")];
    for (const dir of [tmp, home]) fs.mkdirSync(dir, { recursive: true });
    Object.assign(at.env, { TMPDIR: tmp, HOME: home, ANTHROPIC_API_KEY: KEY });
    const ran = await at.pass();
    const json = (/** @type {string} */ file) =>
      lines(join(at.fake, file)).map((line) => JSON.parse(line));
    /** @type {{ argv: string[], boxed: boolean, env: Record<string, string>, got: string[],
     *   beside: string[], base?: string, relayed?: number | string,
     *   vars?: Record<string, string> }[]} */
    const sessions = json("log.jsonl");
    /** @type {{ argv: string[], cwd: string }[]} */
    const boxes = json("bwrap.jsonl");
    const noted = ["leaks", "outside", "gh-key"].flatMap((file) =>
      lines(join(at.fake, file)).map((line) => `${file}: ${line}`),
    );
    // Everything written that a session or a person can read.
    const written = [
      textIn(join(at.fake, "../work/eval-runs")),
      ...["bwrap.jsonl", "gh.jsonl", "state.json"].flatMap((file) => lines(join(at.fake, file))),
      JSON.stringify(sessions.map((s) => s.argv)),
      ran.detail,
    ].join("\n");
    return { ran, sessions, boxes, noted, written, tmp, home };
  };

  /** Runs and reviews that leave links where the grading and the proof of bugs write. */
  const linked = async () => {
    const at = one("linked", ["link", "link-review", "link", "link-review"]);
    const targets = ["target-log", "target-test"].map((name) => join(at.fake, name));
    for (const target of targets) fs.writeFileSync(target, "untouched\n");
    // Folders of the user's, each with files that `strip` would delete.
    const folders = ["grade", "run", "merged"].map((name) => join(at.fake, `target-${name}`));
    const files = folders.flatMap((f) => [join(f, "README.md"), join(f, "docs/x")]);
    for (const file of files) {
      fs.mkdirSync(dirname(file), { recursive: true });
      fs.writeFileSync(file, "untouched\n");
    }
    const ran = await at.pass();
    const now = (/** @type {string} */ folder) =>
      fs.readdirSync(folder, { recursive: true, encoding: "utf8" }).sort();
    const read = (/** @type {string} */ file) =>
      fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "deleted";
    return { ran, targets: [...targets, ...files].map(read), folders: folders.map(now) };
  };

  const install = installs(join(root, "install"), env);
  const [missing, empty, box, gone, main, plain, links] = await Promise.all([
    noKey("missing", undefined),
    noKey("empty", ""),
    noBox(),
    keyGone(),
    boxed("boxed", "Eval: main", ["tinker", "tinker", "tinker", "tinker"]),
    // The first review lists bugs, so their proof installs and tests in temp folders too.
    boxed("boxed-plain", "Eval: plain", ["right", "review", "right", "tinker"]),
    linked(),
  ]);
  return { install, missing, empty, noBox: box, gone, main, plain, links };
}
