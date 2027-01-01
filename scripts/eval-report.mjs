// The pilot's report, from what `run` and `review` saved (docs/specs/harness-eval.md).
// Node built-ins only.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { repeated, saved, SETUPS, write } from "./eval-copy.mjs";
import { parse } from "./eval-session.mjs";

const REPEATS = 3;

/** @type {(path: string) => string[]} */
const namesIn = (path) => (existsSync(path) ? readdirSync(path) : []);
/** Text from a session, kept to its own line. @type {(text: unknown) => string} */
const oneLine = (text) => String(text).replace(/\s+/g, " ").trim();
/** @type {(cells: unknown[]) => string} */
const row = (cells) =>
  `| ${cells.map((c) => String(c).replaceAll("\\", "\\\\").replaceAll("|", "\\|")).join(" | ")} |`;
/** @type {(heads: string[], rows: unknown[][]) => string[]} */
export const table = (heads, rows) => [row(heads), row(heads.map(() => "---")), ...rows.map(row)];
/** @type {(n: number) => string} */
export const dollars = (n) => `$${n.toFixed(2)}`;
/** @type {(n: number) => string} */
export const number = (n) => String(Number(n.toFixed(2)));
/** @type {(values: number[]) => number} */
export const sum = (values) => values.reduce((a, b) => a + b, 0);
/** @type {(values: number[]) => number} */
const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  return (
    sum(sorted.slice((sorted.length - 1) >> 1, (sorted.length >> 1) + 1)) /
    (2 - (sorted.length % 2))
  );
};
/** `of` the known values, saying how many were left out.
 * @template T
 * @param {(T | null)[]} values
 * @param {(known: T[]) => T} of
 * @param {(value: T) => string} format
 */
export function known(values, of, format) {
  const some = /** @type {T[]} */ (values.filter((v) => v !== null));
  const left = values.length - some.length;
  const shown = some.length > 0 || left === 0 ? format(of(some)) : "none";
  return left ? `${shown} (${left} unknown)` : shown;
}

/**
 * Each run that the report needs, with its review if it was graded. `gaps` names what is missing.
 * @param {string} runs
 * @param {string[]} tasks
 */
function collect(runs, tasks) {
  /** @type {string[]} */
  const gaps = [];
  const all = tasks.flatMap((task) =>
    SETUPS.flatMap((setup) =>
      Array.from({ length: REPEATS }, (_, i) => {
        const id = `${task}-${i + 1}-${setup}`;
        const result = saved(runs, "results", id);
        const graded = result?.outcome === "passed" || result?.outcome === "failed";
        const review = graded ? saved(runs, "reviews", id) : undefined;
        if (!result || repeated(result.outcome)) gaps.push(`missing: ${id}`);
        else if (
          graded &&
          (!review || repeated(review.outcome) || review.run !== basename(result.transcript))
        ) {
          gaps.push(`missing review: ${id}`);
        }
        return { id, task, setup, result, review };
      }),
    ),
  );
  return { all, gaps };
}

/**
 * The paid sessions the report does not score: those unscored.jsonl lists, and every other
 * transcript (its grading failed, or its result was set aside or replaced).
 * @type {(runs: string, all: ReturnType<typeof collect>["all"]) => { id: string, outcome: string, reason: string, costUsd: number | null }[]}
 */
function unscoredIn(runs, all) {
  const file = join(runs, "unscored.jsonl");
  const lines = existsSync(file) ? parse(readFileSync(file, "utf8")) : [];
  const scored = all.flatMap(({ result, review }) => (review ? [result, review] : [result]));
  const named = new Set([...lines, ...scored].map((s) => basename(s.transcript)));
  const transcripts = join(runs, "transcripts");
  const orphans = namesIn(transcripts)
    .filter((name) => name.endsWith(".jsonl") && !named.has(name))
    .map((name) => {
      const events = parse(readFileSync(join(transcripts, name), "utf8"));
      const costUsd = events.findLast((e) => e.type === "result")?.total_cost_usd ?? null;
      const id = name.replace(/(-review)?-\d+\.jsonl$/, (_, review) => (review ? " review" : ""));
      return { id, outcome: "not in the results", reason: name, costUsd };
    });
  return [
    ...lines.map((l) => ({
      ...l,
      id: `${l.task}-${l.repeat}-${l.setup}${l.review ? " review" : ""}`,
    })),
    ...orphans,
  ];
}

/** @type {(runs: any[]) => string} */
function recommend(runs) {
  if (runs.filter((r) => r.outcome === "stopped early").length * 2 > runs.length) {
    return "Stop: more than half the runs stopped early.";
  }
  if (runs.every((r) => r.hidden.failed.length === 0)) {
    return "Change the tasks: no graded run failed a hidden test, so the tasks are too easy for hidden tests to tell the setups apart.";
  }
  return "Go on: a graded run failed a hidden test, and no more than half the runs stopped early.";
}

/** @type {(all: ReturnType<typeof collect>["all"]) => { passed: string, regressions: number, bugs: string, unconfirmed: number }} */
function score(all) {
  const reviews = all.flatMap(({ review }) => (review?.outcome === "reviewed" ? [review] : []));
  const bugs = reviews.flatMap((r) => r.bugs);
  const confirmed = bugs.filter((b) => b.confirmed).length;
  // No review is not the same as no bugs.
  const left = all.length - reviews.length;
  return {
    passed: `${all.filter((r) => r.result.outcome === "passed").length}/${all.length}`,
    regressions: sum(all.map((r) => r.result.regressions.length)),
    bugs: left ? `${confirmed} (${left} not reviewed)` : `${confirmed}`,
    unconfirmed: bugs.length - confirmed,
  };
}

/** Writes docs/evals/<date>-pilot.md here, or names what is missing and exits 1. @type {(runs: string, tasks: string[]) => void} */
export function report(runs, tasks) {
  const { all, gaps } = collect(runs, tasks);
  if (gaps.length > 0) {
    process.exitCode = 1;
    return void process.stdout.write(`${gaps.join("\n")}\n`);
  }
  const unscored = unscoredIn(runs, all);
  const results = all.map((r) => r.result);
  const reviews = all.flatMap((r) => (r.review ? [{ ...r.review, id: r.id }] : []));

  const rows = tasks.flatMap((task) =>
    SETUPS.map((setup) => {
      const some = all.filter((r) => r.task === task && r.setup === setup);
      const { passed, regressions, bugs } = score(some);
      const cost = some.map((r) => r.result.costUsd);
      const minutes = some.map((r) => r.result.minutes);
      return [
        ...[task, setup, passed, regressions, bugs],
        known(cost, median, dollars),
        known(minutes, median, number),
      ];
    }),
  );
  const totals = SETUPS.map((setup) => {
    const some = all.filter((r) => r.setup === setup);
    const { passed, regressions, bugs, unconfirmed } = score(some);
    const mine = some.map((r) => r.result);
    const checked = mine.filter((r) => r.check === "passed").length;
    return [
      ...[setup, passed, regressions, bugs, unconfirmed, `${checked}/${mine.length}`],
      known(
        mine.map((r) => r.costUsd),
        sum,
        dollars,
      ),
      known(
        mine.map((r) => r.minutes),
        sum,
        number,
      ),
      known(
        mine.map((r) => r.denied?.length ?? null),
        sum,
        number,
      ),
    ];
  });

  /** @type {(label: string, sessions: { costUsd: number | null }[]) => string} */
  const cost = (label, sessions) =>
    `- ${label}: ${known(
      sessions.map((s) => s.costUsd),
      sum,
      dollars,
    )}`;
  const guessed = reviews.filter((r) => r.outcome === "reviewed");
  const right = guessed.filter((r) => r.guess === r.setup).length;
  const confirmed = reviews.flatMap((r) =>
    r.bugs.flatMap((/** @type {any} */ b) =>
      b.confirmed ? [`- ${r.id}: ${oneLine(b.title)}`] : [],
    ),
  );
  const stopped = [
    ...unscored,
    ...all.flatMap(({ id, result, review }) =>
      [{ ...result, id }, ...(review ? [{ ...review, id: `${id} review` }] : [])].filter(
        (s) => s.outcome === "stopped early",
      ),
    ),
  ].map(({ id, outcome, reason, costUsd }) => {
    const paid = costUsd === null ? "cost unknown" : dollars(costUsd);
    return `- ${id}: ${outcome}, ${oneLine(reason)}, ${paid}`;
  });

  // The maintainer's date, not UTC's.
  const date = new Intl.DateTimeFormat("en-CA").format();
  const head = ["Passed", "Regressions", "Bugs"];
  const parts = [
    [`# Pilot: the harness against no harness, ${date}`],
    [`Pilot: ${tasks.length} tasks. This does not show whether the harness helps.`],
    ["## Recommendation"],
    [recommend(results)],
    ["## Results"],
    table(["Task", "Setup", ...head, "Median cost", "Median minutes"], rows),
    ["## Totals"],
    table(
      [
        "Setup",
        ...head,
        "Unconfirmed bugs",
        "pnpm check passed",
        "Cost",
        "Minutes",
        "Denied requests",
      ],
      totals,
    ),
    ["## Cost"],
    [
      cost("Scored runs", results),
      cost("Reviews", reviews),
      cost("Sessions without a score", unscored),
      cost("Everything", [...results, ...reviews, ...unscored]),
    ],
    ["## Blind review"],
    [
      `The reviewer guessed the setup right in ${right} of ${guessed.length} reviews. Half is what guessing blind gives.`,
    ],
    confirmed.length > 0 ? confirmed : ["No confirmed bugs."],
    ["## Interrupted and stopped"],
    stopped.length > 0 ? stopped : ["None."],
  ];
  const path = `docs/evals/${date}-pilot.md`;
  write(resolve(path), `${parts.map((lines) => lines.join("\n")).join("\n\n")}\n`);
  process.stdout.write(`wrote ${path} (run pnpm format before you commit it)\n`);
}
