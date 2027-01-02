// Scenarios of the API key, the box the sessions run in, and links a run leaves. See README.md.
import * as fs from "node:fs";
import { dirname, join } from "node:path";
import { lines } from "./project.mjs";
import { issue, maker, MIN } from "./requests.mjs";

/** @typedef {ReturnType<ReturnType<typeof maker>>} Scenario */

export const KEY = "test-key-0451";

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
  return { missing, empty, noBox: box, gone, main, plain, links };
}
