// When a harness version is worse than the one it is compared with
// (docs/specs/harness-eval-on-request.md). Pure. Node built-ins only.
import { dollars, number, sum } from "./eval-report.mjs";

/** @typedef {import("./eval-result.mjs").Row} Row */

/** @type {(row: Row) => boolean} */
export const passed = ({ hidden, regressions }) =>
  hidden !== null && hidden[0] === hidden[1] && regressions === 0;

// Stopped early fails too: a harness that leaves no commit must not read as no change.
const fails = (/** @type {Row} */ row) =>
  row.stopped !== null || (row.hidden !== null && !passed(row));

/** @type {(rows: Row[], task: string) => Row[]} */
const of = (rows, task) => rows.filter((row) => row.task === task);

/** The tasks that passed in every run of `before`, or when run again (`retried`), and fail every run
 * of `now`. Without `retried`, one unlucky run would hide the next version's real failure.
 * @type {(now: Row[], before: Row[], retried?: Row[]) => string[]} */
export const suspects = (now, before, retried = []) =>
  [...new Set(now.map((row) => row.task))].filter((task) => {
    const old = of(before, task);
    const good = (old.length > 0 && old.every(passed)) || of(retried, task).some(passed);
    return good && of(now, task).every(fails);
  });

/** What a failing run failed. A stop reason is a code span, so that no text in it is Markdown.
 * @type {(row: Row) => string[]} */
function failures({ stopped, hidden, regressions }) {
  if (stopped !== null) return [`stopped early: \`${stopped.replaceAll("`", "'")}\``];
  return [
    ...(hidden && hidden[0] !== hidden[1] ? ["hidden tests"] : []),
    ...(regressions ? ["regressions"] : []),
  ];
}

/** @type {["cost" | "minutes", (n: number) => string][]} */
const TOTALS = [
  ["cost", dollars],
  ["minutes", number],
];

/**
 * Why `now` is worse than `before`, one string for each problem. A task fails twice before it
 * counts: `extra` has the second run, where `now` has only one, and `retried` that of `before`.
 * @type {(now: Row[], before: Row[], extra?: Row[], retried?: Row[]) => string[]}
 */
export function worse(now, before, extra = [], retried = []) {
  const reasons = suspects(now, before, retried).flatMap((task) => {
    const tries = [...of(now, task), ...of(extra, task)];
    if (tries.length < 2 || !tries.every(fails)) return [];
    const what = [...new Set(tries.flatMap(failures))].join(", ");
    return [`${task} failed ${tries.length} of ${tries.length} runs (${what})`];
  });
  for (const [key, format] of TOTALS) {
    // Only tasks whose figure is known on both sides, or the totals would not compare.
    const tasks = [...new Set(now.map((row) => row.task))];
    const counted = tasks.filter((task) => {
      const rows = [of(now, task), of(before, task)];
      return rows.every((side) => side.length > 0 && side.every((row) => row[key] !== null));
    });
    const [a = 0, b = 0] = [now, before].map((side) =>
      sum(counted.flatMap((task) => of(side, task).map((row) => row[key] ?? 0))),
    );
    // The margin is for floating point: exactly 50% higher is not worse.
    if (b === 0 || a <= b * 1.5 + 1e-9) continue;
    const by = number((a / b - 1) * 100);
    // The table's totals have every known figure, so say when these have fewer.
    const only = counted.length < tasks.length ? ` (only ${counted.join(", ")})` : "";
    reasons.push(`total ${key}${only} ${format(a)} against ${format(b)}, ${by}% higher`);
  }
  return reasons;
}
