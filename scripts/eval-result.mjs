// The result comment of a request (docs/specs/harness-eval-on-request.md). Node built-ins only.
import { exec, saved } from "./eval-copy.mjs";
import { dollars, known, number, sum, table } from "./eval-report.mjs";
import { passed, worse } from "./eval-verdict.mjs";
import { firstLine } from "./harness-eval.mjs";

/** What one task did. `null` is what no session told us. `hidden` is [passed, total].
 * `stopped` is why a run stopped early.
 * @typedef {{ task: string, hidden: number[] | null, regressions: number | null,
 *   bugs: number | null, cost: number | null, minutes: number | null, stopped: string | null }} Row */
/** `rows` has one per run. `extra` has the second runs of tasks that failed: only the verdict reads
 * them. Without `version` it is no harness.
 * @typedef {{ version?: string, commit?: string, finished?: string, models: string[], rows: Row[],
 *   extra: Row[] }} Side */

/** One request's side of a comparison, from what its folder `out` holds.
 * @type {(out: string, request: { version?: string, commit?: string, finished?: string,
 *   runs: { task: string, repeat: number, setup: string, extra?: boolean }[] }) => Side} */
export function sideOf(out, { version, commit, finished, runs }) {
  /** @type {Set<string>} */
  const models = new Set();
  const rowOf = (/** @type {(typeof runs)[number]} */ { task, repeat, setup, extra }) => {
    const id = `${task}-${repeat}-${setup}`;
    const run = saved(out, "results", id);
    // Only a graded run has hidden tests and a review.
    const graded = run?.outcome === "passed" || run?.outcome === "failed";
    const review = graded ? saved(out, "reviews", id) : undefined;
    const used = extra ? [] : [...(run?.models ?? []), ...(review?.models ?? [])];
    for (const model of used) models.add(model);
    const { passed = [], failed = [] } = run?.hidden ?? {};
    const costs = [run?.costUsd ?? null, ...(graded ? [review?.costUsd ?? null] : [])];
    const reviewed = review?.outcome === "reviewed";
    return {
      task,
      hidden: graded ? [passed.length, passed.length + failed.length] : null,
      regressions: graded ? run.regressions.length : null,
      bugs: reviewed ? review.bugs.filter((/** @type {any} */ b) => b.confirmed).length : null,
      cost: costs.includes(null) ? null : sum(costs),
      minutes: run?.minutes ?? null,
      stopped: run?.outcome === "stopped early" ? firstLine(run.reason) : null,
    };
  };
  const rows = runs.filter((r) => !r.extra).map(rowOf);
  const extra = runs.filter((r) => r.extra).map(rowOf);
  return { version, commit, finished, models: [...models].sort(), rows, extra };
}

/** The PRs merged after `from` up to `to`, from `(#n)` at the end of each first-parent subject.
 * Null if git can't tell. @type {(harness: string, from: string, to: string) => number[] | null} */
export function mergedBetween(harness, from, to) {
  const args = ["log", "--first-parent", "--reverse", "--format=%s", `${from}..${to}`];
  const log = exec(harness, "git", args);
  if (log.status !== 0) return null;
  const subjects = log.stdout.toString().split("\n");
  return subjects.flatMap((s) => /\(#(\d+)\)$/.exec(s)?.slice(1).map(Number) ?? []);
}

/** True if a family that both sides used has another version.
 * @type {(a: string[], b: string[]) => boolean} */
const differ = (a, b) =>
  ["opus", "sonnet", "haiku"].some((family) => {
    const [x = "", y = ""] = [a, b].map((m) => m.filter((id) => id.includes(family)).join());
    return x !== "" && y !== "" && x !== y;
  });

/** `before`, unless it has other models: then nothing is compared.
 * @type {(now: Side, before?: Side) => Side | undefined} */
export const comparable = (now, before) =>
  before && !differ(before.models, now.models) ? before : undefined;

/** @type {(pairs: number[][]) => number[]} */
const sumPairs = (pairs) => [0, 1].map((i) => sum(pairs.map((p) => p[i] ?? 0)));

/** @type {["hidden" | "regressions" | "bugs" | "cost" | "minutes", string, (v: any) => string, (v: any[]) => any][]} */
const COLUMNS = [
  ["hidden", "Hidden tests", ([passed, total]) => `${passed}/${total}`, sumPairs],
  ["regressions", "Regressions", number, sum],
  ["bugs", "Confirmed bugs", number, sum],
  ["cost", "Cost", dollars, sum],
  ["minutes", "Minutes", number, sum],
];

/** The table: one row per task and a total, each cell `now (before)` when there is a `before`. A
 * cell adds up the task's runs.
 * @type {(now: Row[], before?: Row[]) => string[]} */
function compare(now, before) {
  // The same tasks on both sides. One the earlier test lacks is unknown there.
  const tasks = [...new Set(now.map((row) => row.task))];
  const sides = before ? [now, before] : [now];
  /** @type {(side: Row[], task: string, key: (typeof COLUMNS)[number][0]) => any[]} */
  const values = (side, task, key) => {
    const found = side.filter((row) => row.task === task).map((row) => row[key]);
    return found.length ? found : [null];
  };
  /** @type {(cells: string[]) => string} */
  const pair = ([a, b]) => (b === undefined ? `${a}` : `${a} (${b})`);
  const rows = tasks.map((task) => [
    task,
    ...COLUMNS.map(([key, , format, add]) =>
      pair(
        sides.map((side) => {
          const found = values(side, task, key);
          return found.every((v) => v === null) ? "unknown" : known(found, add, format);
        }),
      ),
    ),
  ]);
  const total = COLUMNS.map(([key, , format, add]) =>
    pair(
      sides.map((side) =>
        known(
          tasks.flatMap((task) => values(side, task, key)),
          add,
          format,
        ),
      ),
    ),
  );
  return table(["Task", ...COLUMNS.map(([, head]) => head)], [...rows, ["Total", ...total]]);
}

/**
 * The comment. `before` is the last tested version, if any, or for the pull request `pr` the one
 * before it. `prs` is what was merged in between, if that is to be said. `stopped` says why the test
 * did not finish.
 * @param {{ now: Side, before?: Side, prs?: number[] | null, pr?: number, stopped?: string,
 *   spend: { usd: number, unknown: number }, budget?: number }} data
 */
export function resultText({ now, before, prs, pr, stopped, spend, budget }) {
  const short = (/** @type {Side} */ s) =>
    `${s.version?.slice(0, 7)} (commit ${s.commit?.slice(0, 7)})`;
  const plain = now.version === undefined;
  const old = comparable(now, before);
  let against = plain
    ? "No tested version to compare with yet."
    : "First test: there is no earlier version to compare with.";
  if (before && !old) {
    against = "The models differ from the compared version's, so nothing is compared.";
  }
  if (old) {
    // The machine's date, as in `report`.
    const date = old.finished && new Intl.DateTimeFormat("en-CA").format(new Date(old.finished));
    let cell = "now (before). Before:";
    if (pr) cell = "with the PR (before it). Before:";
    if (plain) cell = "without the harness (with it). With:";
    against = `Each cell is ${cell} version ${short(old)}${date ? `, tested ${date}` : ""}.`;
  }
  let title = plain ? "No harness" : `Harness version ${short(now)}`;
  if (pr) title = `PR #${pr}: harness version ${short(now)}`;
  const merged = prs?.length ? prs.map((n) => `#${n}`).join(", ") : prs ? "none" : "unknown";
  const models = (/** @type {string[]} */ list) => list.join(", ") || "unknown";
  const limit = budget !== undefined && Number.isFinite(budget) ? dollars(budget) : "unknown";
  const guessed = spend.unknown
    ? ` No cost figure for ${spend.unknown} ${spend.unknown === 1 ? "session" : "sessions"}: counted as the time cap, or as the cost of one run.`
    : "";
  // An incomplete test gets no verdict, and neither does no harness: it is no new version.
  const reasons =
    old && !stopped && !plain ? worse(now.rows, old.rows, now.extra, old.extra) : undefined;
  const verdict = reasons?.length
    ? `Worse: ${reasons.join("; ")}`
    : "No clear change for the worse";
  const runs = pr
    ? "Two runs per task on each side, added up."
    : "One run per task: only big changes show.";
  const lucky = now.extra
    .filter(passed)
    .map(({ task }) => `${task} failed once and passed when run again.`);
  return [
    ...(reasons ? [`**${verdict}**`] : []),
    ...(stopped ? [`**Incomplete: ${stopped}**`] : []),
    `**${title}**`,
    against,
    compare(now.rows, old?.rows).join("\n"),
    ...lucky,
    runs,
    ...(old && prs !== undefined ? [`Merged PRs in between: ${merged}.`] : []),
    `Models ${plain ? "without the harness" : "now"}: ${models(now.models)}.${before ? ` ${plain ? "With it" : "Before"}: ${models(before.models)}.` : ""}`,
    `Spent on eval requests this month: ${dollars(spend.usd)} of the ${limit} budget.${guessed}`,
  ].join("\n\n");
}
