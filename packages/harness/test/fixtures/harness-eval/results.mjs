// Saved results, reviews and transcripts written by hand, for `report`. See README.md.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** @typedef {ReturnType<typeof import("./project.mjs").project>} Project */
/** @typedef {[outcome: string, costUsd: number | null, minutes: number, more?: {
 *   reason?: string, regressions?: number, denied?: number, check?: string }]} Run */
/** @typedef {[costUsd: number, guess: string | null, confirmed?: string[], unconfirmed?: number]} Review */

const SETUPS = ["harness", "plain"];

/** @type {(path: string, text: string) => void} */
const write = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
/** @type {(work: string, path: string, data: object) => void} */
const json = (work, path, data) =>
  write(join(work, "eval-runs", path), `${JSON.stringify(data, null, 2)}\n`);

let start = 1_700_000_000_000;
/** A transcript, ending in a result event unless `costUsd` is null. @type {(work: string, id: string, costUsd: number | null) => string} */
function transcript(work, id, costUsd) {
  const path = join(work, "eval-runs/transcripts", `${id}-${start++}.jsonl`);
  const init = `${JSON.stringify({ type: "system", subtype: "init" })}\n`;
  const end = { type: "result", subtype: "success", total_cost_usd: costUsd };
  // A killed session leaves half a line.
  write(path, init + (costUsd === null ? '{"type":"ass' : `${JSON.stringify(end)}\n`));
  write(`${path}.stderr`, "");
  return path;
}

/**
 * One saved run and, if given, its review.
 * @type {(work: string, id: string, run: Run, review?: Review) => void}
 */
function save(work, id, [outcome, costUsd, minutes, more = {}], review) {
  const [, task, repeat, setup] = /** @type {string[]} */ (/^(.+)-(\d)-(\w+)$/.exec(id));
  const { reason, regressions = 0, denied = 0, check = "passed" } = more;
  const stopped = outcome === "stopped early";
  const title = "app/math.test.mjs: AC-2: doubles a number";
  const path = transcript(work, id, reason === "time cap" ? null : costUsd);
  write(path.replace(/jsonl$/, "change.patch"), "");
  const about = { task, setup, repeat: Number(repeat), model: "test-model" };
  json(work, `results/${id}.json`, {
    ...about,
    ...{ first: "harness", transcript: path, outcome, ...(reason ? { reason } : {}) },
    success: outcome === "passed",
    hidden: {
      passed: outcome === "passed" ? [title] : [],
      failed: outcome === "failed" ? [title] : [],
    },
    regressions: Array.from({ length: regressions }, (_, i) => `app/math.test.mjs: old ${i}`),
    check: stopped ? null : check,
    models: costUsd === null ? [] : ["main-model"],
    tokens: costUsd === null ? null : 1000,
    costUsd,
    denied: costUsd === null ? null : Array.from({ length: denied }, () => ({ tool_name: "Bash" })),
    minutes,
  });
  if (!review) return;
  const [cost, guess, confirmed = [], unconfirmed = 0] = review;
  const bug = (/** @type {string} */ name, /** @type {boolean} */ yes) => ({
    title: name,
    detail: "a detail",
    test: "app/x.test.mjs",
    code: "",
    confirmed: yes,
    ...(yes ? {} : { why: "the test passes on the run" }),
  });
  json(work, `reviews/${id}.json`, {
    ...about,
    run: basename(path),
    transcript: transcript(work, `${id}-review`, cost),
    ...(guess === null
      ? { outcome: "stopped early", reason: "cost cap" }
      : { outcome: "reviewed" }),
    bugs: [
      ...confirmed.map((name) => bug(name, true)),
      ...Array.from({ length: unconfirmed }, (_, i) => bug(`UNCONFIRMED-${i}`, false)),
    ],
    guess,
    models: ["main-model"],
    tokens: 1000,
    costUsd: cost,
    denied: [],
    minutes: 2,
  });
}

const cap = (/** @type {string} */ reason) => ({ reason });
const failed = { check: "failed" };

/** Every run of two tasks, with the sessions that have no score. @type {(work: string) => void} */
function fullSet(work) {
  /** @type {[string, Run, Review?][]} */
  const runs = [
    ["demo-1-harness", ["passed", 2, 20, { denied: 2 }], [0.5, "harness", ["below zero"], 1]],
    ["demo-2-harness", ["passed", 4, 30, { denied: 1 }], [0.6, "plain"]],
    [
      "demo-3-harness",
      ["failed", 9, 25, { ...failed, regressions: 2 }],
      [0.7, "harness", ["splits a|b\nacross lines", "second"]],
    ],
    ["demo-1-plain", ["passed", 1, 3], [0.4, "plain", [], 2]],
    ["demo-2-plain", ["failed", 0.5, 5, { regressions: 1 }], [0.3, "plain", ["wrong sum"]]],
    ["demo-3-plain", ["stopped early", 30, 50, { ...cap("cost cap"), denied: 3 }]],
    ["again-1-harness", ["stopped early", null, 180, cap("time cap")]],
    ["again-2-harness", ["passed", 2, 10, { denied: 1 }], [0.2, "plain"]],
    ["again-3-harness", ["passed", 4, 12], [0.2, "harness"]],
    ["again-1-plain", ["passed", 1.5, 4, { denied: 2 }], [0.1, "harness"]],
    ["again-2-plain", ["passed", 0.8, 2], [5, null]],
    ["again-3-plain", ["failed", 1.1, 6], [0.1, "plain", [], 1]],
  ];
  for (const [id, run, review] of runs) save(work, id, run, review);
  // A fourth repeat is not part of the pilot, but it was paid for.
  save(work, "demo-4-plain", ["passed", 0.05, 1]);

  const unscored = [
    ["demo-1-harness", "interrupted", "claude failed: usage limit\nsecond | line", 0.11],
    ["demo-2-plain", "leaked", "an answer from GitHub", 0.33],
    ["demo-2-harness", "interrupted", "the reviewer gave no answer", 0.22, true],
  ].map(([id, outcome, reason, costUsd, review]) => {
    const [task, repeat, setup] = String(id).split("-");
    const path = transcript(work, review ? `${id}-review` : String(id), Number(costUsd));
    const line = { task, repeat: Number(repeat), setup, outcome, reason, costUsd };
    return JSON.stringify({ ...line, transcript: path, ...(review ? { review } : {}) });
  });
  write(join(work, "eval-runs/unscored.jsonl"), `${unscored.join("\n")}\n`);
  // Two sessions that nothing names.
  transcript(work, "again-2-harness", 0.77);
  transcript(work, "again-3-plain-review", null);
}

/** Every run of `demo`, one outcome per run, in the order harness 1-3, plain 1-3. @type {(work: string, outcomes: string[]) => void} */
function oneTask(work, outcomes) {
  outcomes.forEach((outcome, i) => {
    const id = `demo-${(i % 3) + 1}-${SETUPS[Math.floor(i / 3)]}`;
    const stopped = outcome === "stopped early";
    const run = /** @type {Run} */ ([outcome, 1, 1, stopped ? cap("no commit") : {}]);
    save(work, id, run, stopped ? undefined : [0.1, "plain"]);
  });
}

/** A run with no result, three results or reviews that don't count, and two missing reviews. @type {(work: string) => void} */
function holes(work) {
  /** @type {Run} */
  const ok = ["passed", 1, 1];
  /** @type {Review} */
  const seen = [0.1, "plain"];
  save(work, "demo-1-plain", ok);
  save(work, "demo-2-plain", ["interrupted", 1, 1, cap("usage limit")]);
  save(work, "demo-3-harness", ["leaked", 1, 1, cap("an answer from GitHub")]);
  save(work, "demo-2-harness", ok, seen);
  save(work, "demo-3-plain", ok, seen);
  /** @type {(id: string, change: object) => void} */
  const change = (id, part) => {
    const path = join(work, "eval-runs/reviews", `${id}.json`);
    json(work, `reviews/${id}.json`, { ...JSON.parse(readFileSync(path, "utf8")), ...part });
  };
  change("demo-2-harness", { run: "demo-2-harness-1.jsonl" });
  change("demo-3-plain", { outcome: "interrupted" });
}

/** The reports `report` wrote in a project, by file name. @type {(work: string) => [string, string][]} */
const written = (work) => {
  const dir = join(work, "docs/evals");
  const names = existsSync(dir) ? readdirSync(dir) : [];
  return names.map((name) => [name, readFileSync(join(dir, name), "utf8")]);
};

/** A report's text, cut up: `section` is the lines under one `##` heading. @type {(text: string) => { section: (title: string) => string[], rows: (title: string) => string[][] }} */
export const parts = (text) => {
  const section = (/** @type {string} */ title) =>
    (text.split(`\n## ${title}\n`)[1]?.split("\n## ")[0] ?? "").split("\n").filter(Boolean);
  /** A table's rows after its header, cut at each `|` that is not escaped. */
  const rows = (/** @type {string} */ title) =>
    section(title)
      .filter((l) => l.startsWith("|"))
      .slice(2)
      .map((l) =>
        l
          .split(/(?<!\\)\|/)
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );
  return { section, rows };
};

/** A money cell that says one cost was left out. @type {(dollars: string) => RegExp} */
export const oneLeftOut = (dollars) => new RegExp(`^\\$${dollars.replace(".", "\\.")}\\D+1\\D*$`);

/**
 * Every `report` scenario.
 * @param {(name: string, file: "one" | "two") => Project} make
 */
export async function reports(make) {
  /** @type {(name: string, file: "one" | "two", fill: (work: string) => void, ...args: string[]) => Promise<import("./project.mjs").Ran & { reports: [string, string][] }>} */
  const run = async (name, file, fill, ...args) => {
    const project = make(name, file);
    fill(project.work);
    const ran = await project.cli(["report", ...args]);
    return { ...ran, reports: written(project.work) };
  };
  const [s, p, f] = ["stopped early", "passed", "failed"];
  const [full, missing, task, repeat, stop, change, goOn] = await Promise.all([
    // Folder names no other scenario uses.
    run("report-full", "two", fullSet),
    run("report-holes", "one", holes),
    run("report-task", "two", fullSet, "--task", "demo"),
    run("report-repeat", "two", fullSet, "--repeat", "3"),
    // Four of six stopped early, and none failed a hidden test: stop comes first.
    run("report-stop", "one", (work) => oneTask(work, [s, s, p, s, s, p])),
    run("report-change", "one", (work) => oneTask(work, [p, p, s, p, p, p])),
    // Exactly half stopped early is not more than half.
    run("report-go-on", "one", (work) => oneTask(work, [s, s, p, s, f, p])),
  ]);
  return { full, missing, usage: [task, repeat], stop, change, goOn };
}
