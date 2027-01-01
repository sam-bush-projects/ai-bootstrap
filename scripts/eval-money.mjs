// What requested eval runs cost (docs/specs/harness-eval-on-request.md). Node built-ins only.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { repeated, saved } from "./eval-copy.mjs";

// Dollars per run until five runs of that kind are finished: the pilot's averages, review included.
const START = { current: 4, plain: 2 };

/**
 * What each finished run of `setup` cost with its review, over every request in `requests`.
 * @type {(requests: string, setup: string) => number[]}
 */
function finished(requests, setup) {
  const folders = existsSync(requests) ? readdirSync(requests) : [];
  return folders.flatMap((folder) => {
    const out = join(requests, folder);
    const results = join(out, "results");
    return (existsSync(results) ? readdirSync(results) : []).flatMap((file) => {
      const id = file.replace(/\.json$/, "");
      const run = saved(out, "results", id);
      // A run stopped by the time cap has no cost figure.
      if (run.setup !== setup || repeated(run.outcome) || run.costUsd === null) return [];
      // Only a graded run gets a review, and it is not finished without it.
      if (run.outcome !== "passed" && run.outcome !== "failed") return [run.costUsd];
      const review = saved(out, "reviews", id);
      if (!review || repeated(review.outcome)) return [];
      return [run.costUsd + (review.costUsd ?? 0)];
    });
  });
}

/** What one run of `setup` is expected to cost. @type {(requests: string, setup: "current" | "plain") => number} */
function perRun(requests, setup) {
  const costs = finished(requests, setup);
  if (costs.length < 5) return START[setup];
  return costs.reduce((a, b) => a + b, 0) / costs.length;
}

/** What `runs` are expected to cost, in dollars. @type {(requests: string, runs: { setup: "current" | "plain" }[]) => number} */
export function estimate(requests, runs) {
  /** @type {{ current?: number, plain?: number }} */
  const each = {};
  return runs.reduce((sum, { setup }) => sum + (each[setup] ??= perRun(requests, setup)), 0);
}
