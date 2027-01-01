// What requested eval runs cost, and what is left of the month's budget
// (docs/specs/harness-eval-on-request.md). Money fails closed: what is not a number fits nothing.
// Node built-ins only.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { repeated, saved } from "./eval-copy.mjs";
import { REVIEW_CAPS } from "./eval-review.mjs";
import { parse } from "./eval-session.mjs";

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
export function perRun(requests, setup) {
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

/** The results, reviews and unscored lines of one request, by the transcript they name.
 * @type {(out: string) => Map<string, { outcome: string }>} */
function records(out) {
  const unscored = join(out, "unscored.jsonl");
  const all = existsSync(unscored) ? parse(readFileSync(unscored, "utf8")) : [];
  for (const kind of ["results", "reviews"]) {
    const dir = join(out, kind);
    for (const file of existsSync(dir) ? readdirSync(dir) : []) {
      all.push(saved(out, kind, file.replace(/\.json$/, "")));
    }
  }
  return new Map(all.flatMap((r) => (r.transcript ? [[basename(r.transcript), r]] : [])));
}

/**
 * What the sessions that started in `now`'s month cost, by the machine's time zone: every
 * request's transcripts, also of runs that saved no result. `unknown` counts those with no cost
 * figure, which `usd` has as the time cap's (`usd` of the run, or the review's own), or else as
 * the expected cost of one run.
 * @type {(requests: string, caps: { usd: number }, now?: Date) => { usd: number, unknown: number }}
 */
export function monthSpend(requests, caps, now = new Date()) {
  const month = (/** @type {Date} */ d) => `${d.getFullYear()}-${d.getMonth()}`;
  const spend = { usd: 0, unknown: 0 };
  for (const folder of existsSync(requests) ? readdirSync(requests) : []) {
    const out = join(requests, folder);
    const dir = join(out, "transcripts");
    const known = records(out);
    for (const name of existsSync(dir) ? readdirSync(dir) : []) {
      // Named by its start.
      const time = /-(\d+)\.jsonl$/.exec(name)?.[1];
      if (!time || month(new Date(Number(time))) !== month(now)) continue;
      const events = parse(readFileSync(join(dir, name), "utf8"));
      const usd = events.findLast((e) => e.type === "result")?.total_cost_usd;
      if (typeof usd === "number") {
        spend.usd += usd;
        continue;
      }
      spend.unknown++;
      // No record: the pass that ran it was killed.
      const outcome = known.get(name)?.outcome ?? "interrupted";
      if (outcome !== "interrupted") {
        spend.usd += /-review-\d+\.jsonl$/.test(name) ? REVIEW_CAPS.usd : caps.usd;
      } else {
        const setup = /-plain(-review)?-\d+\.jsonl$/.test(name) ? "plain" : "current";
        spend.usd += perRun(requests, setup);
      }
    }
  }
  return spend;
}

/** What is left of `budget` after `spent`, in cents. NaN without a budget.
 * @type {(budget: number | undefined, spent: number) => number} */
export const centsLeft = (budget, spent) =>
  Number.isFinite(budget) ? Math.round(Number(budget) * 100) - Math.round(spent * 100) : NaN;

/** In cents, or 9.2 - 1.2 would not fit 8. @type {(usd: number, cents: number) => boolean} */
export const fits = (usd, cents) => Math.round(usd * 100) <= cents;
