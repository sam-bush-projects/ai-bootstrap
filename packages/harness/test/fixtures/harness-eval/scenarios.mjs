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
  const limit = make("limit", ["limit", "good", "limit", "good"]);
  const timed = make("timed", ["hang", "hang"], tasks.timed);
  const leak = make("leak", ["leak", "blocked", "good"]);
  const offline = make("offline", ["install", "install"]);
  writeFileSync(join(offline.fake, "offline"), "");
  /** A scenario whose two sessions do the same step. */
  const twice = (/** @type {string} */ step) => make(step, [step, step]).run();

  const [pairRan, gradedRan, limited, login, crash, late, cost, leaked] = await Promise.all([
    pair.run(),
    graded.run(2),
    // The forced coin flips disagree, so only a `first` read from the results stays the same.
    (async () => [
      await limit.run(1, 0),
      await limit.run(1, 0.99),
      await limit.run(1, 0.99),
      await limit.run(1, 0.99),
    ])(),
    make("login", ["login"]).run(),
    make("crash", ["crash"]).run(),
    timed.run(),
    twice("cost"),
    (async () => [await leak.run(), await leak.run()])(),
  ]);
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
    ...{ pair, pairRan, graded, gradedRan, timed, limited, login, crash, late, cost, leaked },
    ...{ install, unreachable, noVitest, noLoad, valid, one, bad },
  };
}
