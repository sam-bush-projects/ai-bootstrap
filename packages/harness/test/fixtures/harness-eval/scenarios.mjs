// What `harness-eval.test.ts` runs before its tests. See README.md.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { project } from "./project.mjs";
import { reports } from "./results.mjs";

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

  const capped = make("cost", ["cost", "cost"]);
  const rich = make("rich", ["rich", "rich", "review", "review"]);
  const stops = ["good", "good", "limit", "review", "mute", "review", "review"];
  const halted = make("halted", stops);
  /** A usage limit, then no answer, then the rest, then one run that was repeated. */
  const interrupted = async () => {
    await halted.run(1, 0);
    const ran = [await halted.review(), await halted.review(), await halted.review()];
    // As a repeated run would: its result names another transcript.
    const path = join(halted.work, "eval-runs/results/demo-1-harness.json");
    const result = JSON.parse(readFileSync(path, "utf8"));
    const transcript = String(result.transcript).replace(/\.jsonl$/, "1.jsonl");
    for (const end of ["jsonl", "change.patch"]) {
      const old = String(result.transcript).replace(/jsonl$/, end);
      copyFileSync(old, transcript.replace(/jsonl$/, end));
    }
    writeFileSync(path, JSON.stringify({ ...result, transcript }));
    return [...ran, await halted.review()];
  };

  // The fake time is far from UTC, so the report's date must be the local one.
  const zone = new Date().getUTCHours() < 12 ? "Etc/GMT+12" : "Pacific/Kiritimati";
  const reporting = reports((name, file) => project(root, name, { ...env, TZ: zone }, tasks[file]));
  const planted = make("planted", ["plant", "plant", "review", "review"]);
  const deaf = make("deaf", ["vitest", "vitest", "review", "review"]);
  const endless = make("endless", ["good", "none", "endless"], tasks.endless);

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
    capped.run(),
    (async () => [await leak.run(), await leak.run()])(),
  ]);
  const spent = make("spent", ["good", "good", "cost", "leak", "review"]);
  const [richRan, reviewLimit, cappedReview, fresh, full, fullTest, spentRan] = await Promise.all([
    rich.run().then(() => rich.review()),
    interrupted(),
    capped.review(),
    make("fresh").review(),
    twice("full"),
    twice("full-test"),
    (async () => {
      await spent.run();
      return [await spent.review(), await spent.review()];
    })(),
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
  const [report, plantedRan, deafRan, endlessRan] = await Promise.all([
    reporting,
    planted.run().then(() => planted.review()),
    deaf.run().then(() => deaf.review()),
    // Forced to `harness` first: `plain` commits nothing, so there is one review.
    endless.run(1, 0).then(() => endless.review()),
  ]);
  return {
    ...{ report, zone, planted, plantedRan, deafRan, endless, endlessRan },
    ...{ pair, pairRan, graded, gradedRan, timed, limited, login, crash, late, cost, leaked },
    ...{ install, unreachable, noVitest, noLoad, valid, one, bad },
    ...{ rich, richRan, halted, reviewLimit, cappedReview, fresh, full, fullTest, spentRan },
  };
}
