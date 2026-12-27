// What `harness-eval.test.ts` runs before its tests. See README.md.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { project } from "./project.mjs";

/**
 * Every scenario, run side by side. Each has its own folder, and its calls run in order.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 * @param {ReturnType<typeof import("./repo.mjs").makeTaskFile>} tasks
 */
export async function scenarios(root, env, tasks) {
  const make = (/** @type {string} */ name, /** @type {string[]} */ steps = [], file = tasks.one) =>
    project(root, name, env, file, steps);
  const pair = make("pair", ["good", "good"]);
  const graded = make("graded", ["good", "wrong", "none", "breaks"]);
  const offline = make("offline", ["install", "install"]);
  writeFileSync(join(offline.fake, "offline"), "");
  /** A scenario whose two sessions do the same step. */
  const twice = (/** @type {string} */ step) => make(step, [step, step]).run();

  const [pairRan, gradedRan] = await Promise.all([pair.run(), graded.run(2)]);
  const [install, unreachable, noVitest, noLoad, valid, one, bad] = await Promise.all([
    twice("install"),
    offline.run(),
    twice("vitest"),
    twice("load"),
    make("valid", [], tasks.two).cli(["check"]),
    make("one", [], tasks.bad).cli(["check", "--task", "demo"]),
    make("bad", [], tasks.bad).cli(["check"]),
  ]);
  return {
    ...{ pair, pairRan, graded, gradedRan },
    ...{ install, unreachable, noVitest, noLoad, valid, one, bad },
  };
}
