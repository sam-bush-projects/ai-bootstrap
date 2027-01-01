// One throwaway folder that runs `scripts/harness-eval.mjs` with the fakes. See README.md.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";

/** @typedef {"harness" | "plain"} Setup */
/** @typedef {Record<string, unknown> & { first: Setup, regressions: string[], reason: string,
 *   hidden: { passed: string[], failed: string[] } }} Result */
/** @typedef {{ argv: string[], cwd: string, env: Record<string, string> }} Session */
/** @typedef {{ status: number | null, stdout: string, detail: string, sessions: number,
 *   files: Record<string, string>, reviews: Record<string, string> }} Ran */

const fakes = import.meta.dirname;
const script = join(fakes, "../../../../../scripts/harness-eval.mjs");

/** @type {(path: string) => string[]} */
export const lines = (path) =>
  existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean) : [];

/** True while the process runs: a zombie is dead. @type {(pid: string) => boolean} */
export const alive = (pid) => {
  try {
    return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
};

/**
 * @param {string} root
 * @param {string} name
 * @param {NodeJS.ProcessEnv} env
 * @param {string} taskFile
 * @param {string[]} [steps] what the fake claude does, one per session
 */
export function project(root, name, env, taskFile, steps = []) {
  const [work, fake, bin] = ["work", "fake", "bin"].map((dir) => join(root, name, dir));
  for (const dir of [work, fake, bin]) mkdirSync(String(dir), { recursive: true });
  writeFileSync(join(String(fake), "steps.json"), JSON.stringify(steps));
  for (const tool of ["claude", "pnpm"]) {
    // pnpm gets the folder as an argument: no variable of the test's reaches it.
    const state = tool === "pnpm" ? ` '${fake}'` : "";
    const shim = `#!/bin/sh\nexec '${process.execPath}' '${fakes}/${tool}.mjs'${state} "$@"\n`;
    writeFileSync(join(String(bin), tool), shim, { mode: 0o755 });
  }
  const childEnv = {
    ...env,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    HARNESS_EVAL_TASKS: taskFile,
    // The one variable for the fake claude that a session is allowed to get.
    CLAUDE_CONFIG_DIR: fake,
    CLAUDE_CODE_TMPDIR: join(String(fake), "tmp"),
    EVAL_TEST_SECRET: "unused",
    ANTHROPIC_API_KEY: "login",
    GH_TOKEN: "unused",
    GITHUB_TOKEN: "unused",
    NPM_TOKEN: "unused",
  };
  const results = join(String(work), "eval-runs/results");
  const sessions = () =>
    lines(join(String(fake), "log.jsonl")).map((line) => /** @type {Session} */ (JSON.parse(line)));
  /** @type {(n: number, setup: Setup) => Result} */
  const result = (n, setup) =>
    JSON.parse(readFileSync(join(results, `demo-${n}-${setup}.json`), "utf8"));
  /** The result of the i-th session: each pair runs `first`, then the other setup. */
  const nth = (/** @type {number} */ i) => {
    const n = Math.floor(i / 2) + 1;
    const { first } = result(n, "harness");
    return result(n, i % 2 === 0 ? first : first === "harness" ? "plain" : "harness");
  };
  /**
   * @param {string[]} args
   * @param {number} [random] what `Math.random` returns, to force the coin flip
   * @returns {Promise<Ran>}
   */
  const cli = (args, random) => {
    const forced = `data:text/javascript,${encodeURIComponent(`Math.random = () => ${random};`)}`;
    const preload = random === undefined ? [] : ["--import", forced];
    const child = spawn(process.execPath, [...preload, script, ...args], {
      cwd: work,
      env: childEnv,
    });
    let [stdout, stderr] = ["", ""];
    child.stdout.on("data", (data) => (stdout += data));
    child.stderr.on("data", (data) => (stderr += data));
    return new Promise((resolve) => {
      child.on("close", (status) => {
        const texts = (/** @type {string} */ dir) =>
          Object.fromEntries(
            (existsSync(dir) ? readdirSync(dir) : []).map((file) => [
              file,
              readFileSync(join(dir, file), "utf8"),
            ]),
          );
        const [files, reviews] = [texts(results), texts(join(results, "../reviews"))];
        const detail = `status ${status}\n${stdout}${stderr}`;
        resolve({ status, stdout, detail, sessions: sessions().length, files, reviews });
      });
    });
  };
  const run = (repeat = 1, /** @type {number | undefined} */ random = undefined) =>
    cli(["run", "--task", "demo", "--repeat", String(repeat)], random);
  const review = () => cli(["review", "--task", "demo", "--repeat", "1"]);
  const paths = { work: String(work), fake: String(fake), bin: String(bin), env: childEnv };
  return { ...paths, cli, run, review, sessions, result, nth };
}
