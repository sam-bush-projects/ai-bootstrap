import { execFileSync, spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative, sep } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";
import { kindScenarios } from "./fixtures/harness-eval/kinds.mjs";
import { limitScenarios } from "./fixtures/harness-eval/limits.mjs";
import { KEY, listenerScenarios } from "./fixtures/harness-eval/listener.mjs";
import { forwarded, program, proxyScript, streamed } from "./fixtures/harness-eval/relay.mjs";
import { TOKEN, turnedAway } from "./fixtures/harness-eval/relay.mjs";
import * as task from "./fixtures/harness-eval/repo.mjs";
import { MODEL, requestScenarios } from "./fixtures/harness-eval/requests.mjs";
import * as template from "./fixtures/harness-eval/template.mjs";
import { verdictScenarios } from "./fixtures/harness-eval/verdict.mjs";

const fixtures = join(import.meta.dirname, "fixtures/harness-eval");
const current = join(repoRoot, "scripts/eval-current.mjs");
const prettier = join(
  dirname(createRequire(import.meta.url).resolve("prettier/package.json")),
  "bin/prettier.cjs",
);
let root: string;
let env: NodeJS.ProcessEnv;
let source: ReturnType<typeof task.makeCurrentTask>;
let tiny: ReturnType<typeof template.makeTemplate>;
let requests: Awaited<ReturnType<typeof requestScenarios>>;
type Ran = (typeof requests)["none"];
let limits: Awaited<ReturnType<typeof limitScenarios>>;
let verdicts: Awaited<ReturnType<typeof verdictScenarios>>;

/** Calls one export of a script once per argument list, in a child with a clean env. */
function call<T = string>(name: string, calls: unknown[][], script = current): T[] {
  const code = `const m = await import(process.argv[1]);
    const calls = JSON.parse(process.argv[3]);
    console.log(JSON.stringify(calls.map((args) => m[process.argv[2]](...args))));`;
  const args = ["--input-type=module", "-e", code, script, name, JSON.stringify(calls)];
  const ran = spawnSync(process.execPath, args, { cwd: root, env, encoding: "utf8" });
  expect(ran.status, ran.stderr).toBe(0);
  return JSON.parse(ran.stdout) as T[];
}

/** The bodies of the comments on an issue, and whether it is open. */
const comments = (ran: Ran, issue: number) => (ran.state.comments[issue] ?? []).map((c) => c.body);
const stateOf = (ran: Ran, issue: number) =>
  ran.state.issues.find((i) => i.number === issue)?.state;
const exits = (ran: Ran, status: number) => expect(ran.status, ran.detail).toBe(status);
/** The signed-in user's comments with a table: the results. */
const resultsOn = (ran: Ran, issue: number) =>
  (ran.state.comments[issue] ?? []).filter(
    (c) => c.user.login === "maintainer" && /\|\s*:?-{3}/.test(c.body),
  );
/** The one result on an issue. */
function result(ran: Ran, issue: number) {
  const found = resultsOn(ran, issue);
  expect(found, ran.detail).toHaveLength(1);
  return found[0]?.body ?? "";
}
/** The cells of the table row that starts with `name`. */
function cells(body: string, name: string) {
  const rows = body.split("\n").map((line) =>
    line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.replaceAll("*", "").trim().replace(/\s+/g, " ")),
  );
  return rows.find((row) => row[0]?.replace(/s$/, "") === name.replace(/s$/, ""))?.slice(1);
}
const ONE_RUN = "One run per task: only big changes show.";
/** The pass at `i` of several. */
const at = (passes: Ran[], i: number) => passes[i] as Ran;
/** No session, one comment that matches each of `says`, and a closed issue. */
function refused(passes: Ran[], says: RegExp[]) {
  const ran = at(passes, 0);
  exits(ran, 0);
  expect(at(passes, 1).sessions, ran.detail).toEqual([]);
  expect(comments(at(passes, 1), 5), ran.detail).toHaveLength(1);
  for (const text of says) expect(comments(ran, 5)[0]).toMatch(text);
  expect(stateOf(ran, 5)).toBe("closed");
}
/** One result that starts with `Incomplete` and matches `why`, on a closed issue. */
function incomplete(ran: Ran, why: RegExp) {
  const body = result(ran, 5);
  expect(body).toMatch(/^\**Incomplete/);
  expect(body).toMatch(why);
  expect(stateOf(ran, 5)).toBe("closed");
  expect(body).not.toMatch(VERDICT);
  return body;
}
const VERDICT = /Worse|No clear change/;
/** How many table rows start with `name`. */
const rowsOf = (body: string, name: string) =>
  body.split("\n").filter((line) => new RegExp(`^\\|\\W*${name}\\b`).test(line)).length;
/** A `Row` of a task that passed, with `more` changed. */
const row = (task: string, more: object = {}) => ({
  ...{ task, hidden: [2, 2], regressions: 0, bugs: 0, cost: 1, minutes: 1, stopped: null },
  ...more,
});

let kinds: Awaited<ReturnType<typeof kindScenarios>>;

let listener: Awaited<ReturnType<typeof listenerScenarios>>;
/** True if a box can start here, also inside another one: the real `bwrap`. */
const canBox =
  spawnSync("bwrap", [
    ...["--ro-bind", "/", "/", "--", "bwrap", "--unshare-pid"],
    ...["--ro-bind", "/", "/", "--proc", "/proc", "--", "true"],
  ]).status === 0;

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "eval-current-")));
  const bin = join(root, "bin");
  fs.mkdirSync(bin);
  const shim = `#!/bin/sh\nexec '${process.execPath}' '${fixtures}/pnpm.mjs' '${root}' "$@"\n`;
  fs.writeFileSync(join(bin, "pnpm"), shim, { mode: 0o755 });
  const path = `${bin}${delimiter}${process.env.PATH}`;
  // HOME too, so no git config of this machine reaches the copy.
  env = { ...cleanEnv(), HOME: root, GIT_CONFIG_NOSYSTEM: "1", PATH: path };
  source = task.makeCurrentTask(root, env);
  tiny = template.makeTemplate(root, env);
  [requests, limits, verdicts, kinds, listener] = await Promise.all([
    requestScenarios(join(root, "requests"), env),
    limitScenarios(join(root, "limits"), env),
    verdictScenarios(join(root, "verdicts"), env),
    kindScenarios(join(root, "kinds"), env),
    listenerScenarios(join(root, "listener"), env),
  ]);
}, 300_000);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("harness-eval-on-request", () => {
  let dir: string;
  let made: string | undefined;
  /** The one `current` copy the AC-1 tests share. Made on first use, so each test shows why not. */
  function copy() {
    if (made) return made;
    const { bare, task: demo } = source;
    const { harness, commit } = tiny;
    dir = join(root, "copy");
    fs.rmSync(dir, { recursive: true, force: true });
    [made] = call("makeCurrent", [[bare, harness, dir, demo, commit]]);
    return made;
  }
  const read = (path: string) => fs.readFileSync(join(dir, path), "utf8");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: dir, env, encoding: "utf8" }).trim();
  const squash = (text: string) => text.replace(/\s/g, "");

  it("AC-1: current has the commit's harness files and none of those left out", () => {
    copy();
    for (const path of template.COPIED) {
      expect(squash(read(path)), path).toBe(squash(template.content(path, "v1")));
    }
    for (const path of [...template.LEFT_OUT, ...task.TASK_HARNESS, ".claude/rules/later.md"]) {
      expect(fs.existsSync(join(dir, path)), path).toBe(false);
    }
    expect(git("ls-files", "-s", ".claude/hooks/run.sh")).toMatch(/^100755 /);
    expect(fs.statSync(join(dir, ".claude/hooks/run.sh")).mode & 0o111).not.toBe(0);
    expect(read("docs/specs/demo.md")).toContain("status: approved");
  });

  it("AC-1: AGENTS.md has the task's five sections and the template's others", () => {
    copy();
    const [top, ...sections] = read("AGENTS.md").split(/^## /m);
    expect(top?.trim()).toBe("# AGENTS.md");
    const got = sections.map((s) => {
      const [name, ...body] = s.split("\n");
      return [name, body.join("\n").trim()];
    });
    const others = ["Dependency rules", "Conventions"];
    const want = template.SECTIONS.map((name) => {
      if (name === "Product") return [name, task.PRODUCT];
      return [name, others.includes(name) ? `v1 template ${name}` : `task ${name}`];
    });
    expect(got).toEqual(want);
  });

  it("AC-1: package.json gains the node scripts/ commands, without check and the eval's", () => {
    copy();
    const pkg = JSON.parse(read("package.json")) as Record<string, unknown>;
    expect(pkg.scripts).toEqual({
      ...task.TASK_SCRIPTS,
      handoffs: "node scripts/handoffs.mjs",
      "slice:size": "node scripts/slice-size.mjs",
    });
    expect(pkg).toMatchObject({ name: "task", type: "module" });
    expect(pkg.devDependencies).toEqual({ zod: "1.0.0" });
  });

  it("AC-1: one commit, origin/main at it, a clean tree, and the task's format check passes", () => {
    const id = copy();
    expect(git("rev-list", "--all", "--count")).toBe("1");
    expect(git("rev-parse", "HEAD")).toBe(id);
    expect(git("rev-parse", "origin/main")).toBe(id);
    expect(git("status", "--porcelain")).toBe("");
    const check = spawnSync(process.execPath, [prettier, "--check", "."], {
      cwd: dir,
      env,
      encoding: "utf8",
    });
    expect(check.status, check.stderr).toBe(0);
  });

  it("AC-2: the harness version is the last commit that changed a measured file", () => {
    const { harness, steps } = template.makeHistory(root, env);
    const got = call(
      "harnessVersion",
      steps.map((step) => [harness, step.commit]),
    );
    const named = (ids: string[]) => ids.map((id, i) => `${steps[i]?.what}: ${id}`);
    expect(named(got)).toEqual(named(steps.map((step) => step.version)));
  });

  it("AC-2: Eval: main grades and reviews each task once, names version and models, and closes the issue", () => {
    const { ran, commit, version } = requests.main;
    exits(ran, 0);
    const [results, reviews] = [ran.results(5), ran.reviews(5)];
    const about = { setup: "current", model: MODEL, models: ["main-model", "agent-model"] };
    expect(results).toMatchObject(
      ["again", "demo"].map((name) => ({
        ...about,
        task: name,
        commit,
        version,
        outcome: "passed",
      })),
    );
    expect(reviews).toMatchObject(
      ["again", "demo"].map((name) => ({ ...about, task: name, outcome: "reviewed" })),
    );
    const [start, ...more] = comments(ran, 5);
    expect(more).toEqual([result(ran, 5)]);
    expect(start).toContain(commit.slice(0, 7));
    expect(start).toMatch(/\b(2|two) runs\b/i);
    expect(start).toMatch(/\$8(\.00)?(?!\.?\d)/);
    expect(stateOf(ran, 5)).toBe("closed");
    // The pull request, the unlabelled issue and the newer request are left alone.
    for (const other of [3, 4, 9]) {
      expect([comments(ran, other), stateOf(ran, other)], `#${other}`).toEqual([[], "open"]);
    }
    expect(ran.sessions.map((s) => s.review).sort()).toEqual([false, false, true, true]);
    for (const { review, dir } of ran.sessions) {
      const has = (path: string) => fs.existsSync(join(dir, path));
      const files = ["CLAUDE.md", ".claude/settings.json", "scripts/handoffs.mjs"];
      expect(files.map(has), dir).toEqual(files.map(() => !review));
      if (!review) continue;
      const manifest = fs.readFileSync(join(dir, "package.json"), "utf8");
      expect(manifest).toContain("left-pad");
      expect(manifest).not.toContain("node scripts/");
    }
  });

  it("AC-2: a main that moves during the test changes no result's commit", () => {
    const { first, stopped, ran } = requests.moved;
    exits(stopped, 1);
    expect(stateOf(stopped, 5)).toBe("open");
    exits(ran, 0);
    const results = ran.results(5);
    expect(results).toMatchObject(
      ["again", "demo"].map((task) => ({ task, commit: first, version: first })),
    );
    // Two runs and two reviews, and the one that was interrupted.
    expect(ran.sessions).toHaveLength(5);
    for (const { review, dir } of ran.sessions) {
      if (review) continue;
      expect(fs.readFileSync(join(dir, ".claude/rules/a.md"), "utf8")).toContain("v1");
    }
    expect(comments(ran, 5)).toHaveLength(2);
    expect(stateOf(ran, 5)).toBe("closed");
  });

  it("AC-2: a version already tested with the same model starts no session and links that result", () => {
    const { again, unmeasured, otherModel } = requests.main;
    for (const [ran, issue] of [[again, 9] as const, [unmeasured, 10] as const]) {
      exits(ran, 0);
      expect(ran.sessions, `#${issue}`).toHaveLength(4);
      const url = resultsOn(requests.main.ran, 5)[0]?.html_url ?? "no result comment on #5";
      expect(url).toContain("/issues/5#issuecomment-");
      expect(comments(ran, issue).join("\n")).toContain(url);
      expect(stateOf(ran, issue)).toBe("closed");
    }
    // Another model: sessions do start. The first one hits a usage limit.
    exits(otherModel, 1);
    expect(otherModel.sessions).toHaveLength(5);
  });

  it("AC-2: no labelled request, also after a harness merge, prints no request and exits 0", () => {
    const ran = requests.none;
    exits(ran, 0);
    expect(ran.stdout).toBe("eval-requests: no request\n");
    expect(ran.sessions).toEqual([]);
    expect(ran.state.comments).toEqual({});
  });

  it("AC-2: the estimate is the average of the finished runs once there are five", () => {
    // Five runs and their reviews average $6; with four finished the start value of $4 holds.
    expect(comments(requests.five, 5).join("\n"), requests.five.detail).toMatch(
      /\$12(\.00)?(?!\.?\d)/,
    );
    expect(comments(requests.fewer, 5).join("\n"), requests.fewer.detail).toMatch(
      /\$8(\.00)?(?!\.?\d)/,
    );
  });

  it("AC-2: the task file names a full model and the harness repo", () => {
    const path = join(repoRoot, "scripts/harness-eval-tasks.json");
    const config = JSON.parse(fs.readFileSync(path, "utf8")) as Record<string, unknown>;
    expect(config.model).toMatch(/^claude-/);
    expect(config.harness).toMatch(/ai-bootstrap(\.git)?$/);
  });

  it("AC-3: one comment has the rows, totals, PRs, models, month's spend and the one-run line", () => {
    const { ran, before, now } = requests.compared;
    exits(ran, 0);
    expect(ran.sessions).toEqual([]);
    const body = result(ran, 5);
    // Hidden tests, regressions, confirmed bugs, cost with the review, minutes: now (before).
    expect(Object.fromEntries(["demo", "again", "Total"].map((n) => [n, cells(body, n)]))).toEqual({
      demo: ["1/2 (2/2)", "1 (0)", "1 (0)", "$2.50 ($3.50)", "12.5 (10)"],
      again: ["2/2 (0/2)", "0 (2)", "0 (1)", "$1.25 ($1.75)", "7.25 (8)"],
      Total: ["3/4 (2/4)", "1 (2)", "1 (1)", "$3.75 ($5.25)", "19.75 (18)"],
    });
    for (const text of [before.slice(0, 7), now.slice(0, 7), ONE_RUN]) {
      expect(body).toContain(text);
    }
    expect(body.match(/#(10|12|13|14)\b/g)?.sort()).toEqual(["#12", "#13"]);
    for (const model of ["opus-5-6", "sonnet-5-6", "haiku-4-5-20251001"]) {
      expect(body).toContain(`claude-${model}`);
    }
    // This month: the $3.75 of this request and the $6 of a session with no saved result.
    expect(body).toMatch(/month.*\$9\.75|\$9\.75.*month/i);
    expect(stateOf(ran, 5)).toBe("closed");
  });

  it("AC-3: compares with the version that finished last, and says what is unknown", () => {
    const ran = requests.gaps;
    exits(ran, 0);
    const body = result(ran, 5);
    // Issue 1 finished after issue 2. It had no `again`; this test's `demo` hit the time cap.
    expect(body).toContain("2026-11-09");
    // AC-8: a total alone is enough. `again` has no figure before.
    expect(body).toMatch(/^\**Worse: total minutes \(only demo\) 180 against 12\.5/);
    expect(cells(body, "demo")).toEqual([
      ...["unknown (1/2)", "unknown (1)", "unknown (1)", "unknown ($2.50)", "180 (12.5)"],
    ]);
    expect(cells(body, "again")).toEqual([
      ...["2/2 (unknown)", "0 (unknown)", "0 (unknown)", "$1.25 (unknown)", "7.25 (unknown)"],
    ]);
    expect(cells(body, "Total")?.[3]).toBe("$1.25 (1 unknown) ($2.50 (1 unknown))");
    // $9.00 with a figure, and the $7 time cap for the run that has none.
    const spent = body.split("\n").find((line) => /month/i.test(line)) ?? "";
    expect(spent).toMatch(/\$16\.00/);
    expect(spent).toMatch(/\$90\.00/);
    expect(spent).toMatch(/\b(1|one) session|(unknown|figure): (1|one)\b/i);
  });

  it("AC-3: a first test, or different models, says so and compares nothing", () => {
    const first = result(requests.once.after.ran, 5);
    expect(first).toMatch(/\bfirst\b|nothing to compare|no (earlier|previous)/i);
    const minutes: unknown = expect.stringMatching(/^\d+(\.\d+)?$/);
    for (const name of ["demo", "again"]) {
      expect(cells(first, name), name).toEqual(["2/2", "0", "0", "$2.50", minutes]);
    }
    expect(first).not.toMatch(VERDICT);
    expect(cells(first, "Total")).toEqual(["4/4", "0", "0", "$5.00", minutes]);

    const { ran } = requests.differ;
    exits(ran, 0);
    const body = result(ran, 5);
    // `demo` fails, and passed before: with nothing to compare, it is not run again.
    expect(ran.sessions).toEqual([]);
    expect(body).not.toMatch(VERDICT);
    expect(body).toMatch(/models?\b.*(differ|compar)|(differ|compar).*\bmodels?/i);
    expect(cells(body, "demo")).toEqual(["1/2", "1", "1", "$2.50", "12.5"]);
    expect(cells(body, "again")).toEqual(["2/2", "0", "0", "$1.25", "7.25"]);
    expect(cells(body, "Total")).toEqual(["3/4", "1", "1", "$3.75", "19.75"]);
    for (const earlier of ["$3.50", "$1.75", "$5.25"]) expect(body).not.toContain(earlier);
  });

  it("AC-3: a pass that ends before the comment is posted, or just after, leaves exactly one result comment", () => {
    const { after, before } = requests.once;
    for (const [when, { failed, ran }, posted] of [
      ["after", after, 1],
      ["before", before, 0],
    ] as const) {
      expect([failed.status === 0, stateOf(failed, 5)], failed.detail).toEqual([false, "open"]);
      expect(resultsOn(failed, 5), when).toHaveLength(posted);
      exits(ran, 0);
      expect(ran.sessions, when).toHaveLength(4);
      expect(result(ran, 5), when).toContain(ONE_RUN);
      expect(stateOf(ran, 5), when).toBe("closed");
    }
    // The comment that was found, not posted again, is the one a later request links.
    const url = resultsOn(after.ran, 5)[0]?.html_url ?? "no result comment";
    expect(comments(after.next, 6).join("\n"), after.next.detail).toContain(url);
  });

  it("AC-6: an estimate over what is left of the month refuses, and one that fits exactly starts", () => {
    refused(limits.short, [/budget/i, /\$8\.00/, /\$(7\.99|1\.21)/]);
    refused(limits.unset, [/budget/i]);
    const ran = at(limits.exact, 0);
    exits(ran, 1);
    expect([ran.sessions.length, stateOf(ran, 5)], ran.detail).toEqual([1, "open"]);
  });

  it("AC-6: a budget that runs out stops the test, and the next month only posts it", () => {
    const { failed, ran, again } = limits.out;
    expect([failed.status === 0, failed.sessions.length], failed.detail).toEqual([false, 2]);
    expect([resultsOn(failed, 5), stateOf(failed, 5)]).toEqual([[], "open"]);
    exits(ran, 0);
    expect(ran.sessions).toHaveLength(2);
    const body = incomplete(ran, /budget/i);
    expect(cells(body, "demo")?.slice(0, 4)).toEqual(["2/2", "0", "0", "$6.00"]);
    expect(cells(body, "again")?.[0]).toBe("unknown");
    // The same version again: an incomplete result is no tested version.
    expect([again.sessions.length, stateOf(again, 6)], again.detail).toEqual([3, "open"]);
  });

  it("AC-6: a run that uses up the budget gets no review", () => {
    const ran = limits.noReview;
    exits(ran, 0);
    expect(
      ran.sessions.map((s) => s.review),
      ran.detail,
    ).toEqual([false]);
    incomplete(ran, /budget/i);
  });

  it("AC-6: the task file allows $90 a month", () => {
    const path = join(repoRoot, "scripts/harness-eval-tasks.json");
    expect(JSON.parse(fs.readFileSync(path, "utf8"))).toMatchObject({ budgetUsd: 90 });
  });

  it("AC-6: a session with no cost figure counts as its cap, or as the cost of one run", () => {
    const ran = limits.noFigure;
    exits(ran, 0);
    // $3.75 with a figure, $7 and $5 for the time caps, $4 for each of the other two.
    expect(result(ran, 5)).toMatch(/month.*\$23\.75|\$23\.75.*month/i);
  });

  it("AC-7: an interrupted run waits 30 minutes, then only that run is repeated", () => {
    const [first, early, late] = [0, 1, 2].map((i) => at(limits.wait, i)) as [Ran, Ran, Ran];
    exits(first, 1);
    exits(early, 0);
    expect(early.stdout).toMatch(/^eval-requests: waiting until/m);
    expect(early.sessions).toHaveLength(3);
    exits(late, 0);
    expect(late.sessions.map((s) => s.review)).toEqual([false, true, false, false, true]);
    expect(stateOf(late, 5)).toBe("closed");
    expect(result(late, 5)).not.toContain("Incomplete");
  });

  it("AC-7: three crashes in a row stop the test; a limit, a login error or a finished session in between does not add up", () => {
    for (const passes of [limits.crashes, limits.full]) {
      const ran = at(passes, 4);
      expect(ran.sessions, ran.detail).toHaveLength(3);
      incomplete(ran, /crash|interrupt|fail|ENOSPC/i);
    }
    const ran = at(limits.mixed, 6);
    exits(ran, 0);
    expect(ran.sessions).toHaveLength(10);
    expect(result(ran, 5)).not.toContain("Incomplete");
    expect(stateOf(ran, 5)).toBe("closed");
  });

  it("AC-7: 24 hours without a finished run adds one comment with the last error", () => {
    const counts = limits.silent.map((ran) => comments(ran, 5).length);
    expect(counts, at(limits.silent, 3).detail).toEqual([1, 1, 2, 2]);
    expect(comments(at(limits.silent, 3), 5)[1]).toMatch(/usage limit/i);
    expect(stateOf(at(limits.silent, 3), 5)).toBe("open");
  });

  it("AC-7: an issue closed by hand while a session runs gets no further session", () => {
    const [ran, later] = [at(limits.closed, 0), at(limits.closed, 1)];
    exits(ran, 0);
    exits(later, 0);
    expect(later.sessions, ran.detail).toHaveLength(1);
    expect(resultsOn(later, 5)).toEqual([]);
  });

  it("AC-7: a second pass does nothing while one runs, and a killed pass blocks no later one", () => {
    const { second, asked, first } = limits.busy;
    exits(second, 0);
    expect(second.stdout).toBe("eval-requests: already running\n");
    expect([second.sessions.length, asked], second.detail).toEqual([1, 0]);
    exits(first, 0);
    const ran = limits.killed;
    exits(ran, 0);
    expect(ran.sessions, ran.detail).toHaveLength(5);
    expect(result(ran, 5)).not.toContain("Incomplete");
  });

  it("AC-8: worse() names a task that fails twice, and a total more than 50% higher", () => {
    const [ok, bad] = [row("demo"), row("demo", { hidden: [1, 2] })];
    const regressed = row("demo", { regressions: 1 });
    const cut = row("demo", { hidden: null, regressions: null, stopped: "time cap" });
    const two = (key: string, a: number | null, b: number | null) => [
      row("demo", { [key]: a }),
      row("again", { [key]: b }),
    ];
    type Case = [string, object[], object[], object[], RegExp[], object[]?];
    const totals = ["cost", "minutes"].flatMap((key): Case[] => {
      const says = [new RegExp(key === "cost" ? "cost" : "minutes|time", "i")];
      return [
        [`${key} 50% higher`, two(key, 10, 5), two(key, 5, 5), [], []],
        [`${key} a bit more`, two(key, 10.01, 5), two(key, 5, 5), [], says],
        // 0.01 + 0.05 is 0.060000000000000005, and 1.5 times 0.01 + 0.03 is 0.06.
        [`${key} in floating point`, two(key, 0.01, 0.05), two(key, 0.01, 0.03), [], []],
        [`${key} unknown now`, two(key, 10, null), two(key, 5, 100), [], says],
        [`${key} unknown before`, two(key, 5, 100), two(key, 5, null), [], []],
      ];
    });
    const cases: Case[] = [
      ...totals,
      ["fails once", [bad], [ok], [], []],
      ["fails twice", [bad], [ok], [bad], [/demo/]],
      ["passes when run again", [bad], [ok], [row("demo", { cost: 99, minutes: 99 })], []],
      ["failed before", [bad], [bad], [bad], []],
      ["failed once before", [bad], [bad], [bad], [/demo/], [ok]],
      ["failed twice before", [bad], [bad], [bad], [], [bad]],
      ["stopped early twice", [cut], [ok], [cut], [/demo/]],
      ["regressions", [regressed], [ok], [regressed], [/demo/]],
      ["PR: both fail", [bad, bad], [ok, ok], [], [/demo/]],
      ["PR: one passes", [bad, ok], [ok, ok], [], []],
      ["PR: one failed before", [bad, bad], [ok, bad], [], []],
    ];
    const verdict = join(repoRoot, "scripts/eval-verdict.mjs");
    const calls = cases.map(([, now, before, extra, , retried]) => [
      now,
      before,
      extra,
      retried ?? [],
    ]);
    const got = call<string[]>("worse", calls, verdict);
    expect(got.map((reasons, i) => [cases[i]?.[0], reasons])).toEqual(
      cases.map(([what, , , , says]) => [what, says.map((s): unknown => expect.stringMatching(s))]),
    );
  });

  it("AC-8: a task that passed before and fails twice makes the result start with Worse", () => {
    const ran = verdicts.worse;
    exits(ran, 0);
    expect(ran.sessions.map((s) => s.review)).toEqual([false, true, false, true, false, true]);
    const runs = [ran.results(5), ran.reviews(5)].map((all) => all.map((r) => [r.task, r.repeat]));
    const want = [["again", 1], ["demo", 1], ["demo", 2]]; // prettier-ignore
    expect(runs[0]).toEqual(want);
    // The wrong change is graded as failed both times, and each run is reviewed.
    expect(runs[1]).toEqual(want);
    const body = result(ran, 5);
    expect(body).toMatch(/^\**Worse\b.*demo/);
    expect([rowsOf(body, "demo"), rowsOf(body, "again")]).toEqual([1, 1]);
    expect(cells(body, "demo")?.slice(0, 4)).toEqual(["0/2 (2/2)", "0 (0)", "0 (0)", "$2.50 ($3.50)"]); // prettier-ignore
    expect(cells(body, "Total")?.[3]).toBe("$5.00 ($7.00)");
    expect(stateOf(ran, 5)).toBe("closed");
    // The first test has nothing to compare with: no extra run, and no verdict.
    const { first } = verdicts;
    exits(first, 0);
    expect(first.sessions).toHaveLength(4);
    expect(result(first, 5)).not.toMatch(VERDICT);
  });

  it("AC-8: a task that fails once and then passes is no change for the worse", () => {
    const { ran, next } = verdicts.luck;
    exits(ran, 0);
    expect(ran.sessions).toHaveLength(6);
    const body = result(ran, 5);
    expect(body).toMatch(/^\**No clear change for the worse/);
    expect(body).toMatch(/^(?=.*\bdemo\b)(?=.*fail)(?=.*pass).*$/im);
    expect(cells(body, "demo")?.[0]).toBe("0/2 (2/2)");
    // The next version compares with the first runs, not with the extra one.
    exits(next, 0);
    expect(next.sessions).toHaveLength(10);
    const later = result(next, 6);
    expect([rowsOf(later, "demo"), rowsOf(later, "again")]).toEqual([1, 1]);
    expect(cells(later, "demo")?.[0]).toBe("2/2 (0/2)");
    expect(cells(later, "Total")?.[3]).toBe("$5.00 ($5.00)");
  });

  it("AC-8: an interrupted extra run is the only one repeated", () => {
    const { failed, ran } = verdicts.limited;
    exits(failed, 1);
    expect([failed.sessions.length, stateOf(failed, 5)], failed.detail).toEqual([5, "open"]);
    expect(resultsOn(failed, 5)).toEqual([]);
    exits(ran, 0);
    expect(ran.sessions.map((s) => s.review).slice(4)).toEqual([false, false, true]);
    expect(result(ran, 5)).toMatch(/^\**Worse\b.*demo/);
  });

  it("AC-4: a merged PR gets two results per task before it and two with it, in the order of the coin flips", () => {
    const { before, merge, stopped, ran, request } = kinds.pr;
    exits(stopped, 1);
    expect([stopped.sessions.length, stateOf(stopped, 5)], stopped.detail).toEqual([7, "open"]);
    exits(ran, 0);
    // `w` is with the PR, `b` before it. The fourth run hit a limit and is repeated alone.
    const order = { demo: "bwwb", again: "wbbw" };
    const held = ran.sessions
      .filter((s) => !s.review)
      .map(({ dir }) => {
        const read = (path: string) => fs.readFileSync(join(dir, path), "utf8");
        expect(read("docs/testing.md"), dir).toContain("main before the PR");
        expect(read(".claude/rules/a.md"), dir).not.toContain("after the PR");
        return read(".claude/rules/a.md").includes("with the PR") ? "w" : "b";
      });
    expect(held.join("")).toBe("bwwbbwbbw");
    expect(ran.sessions).toHaveLength(17);
    const want = Object.entries(order).flatMap(([task, arms]) =>
      [...arms].map((arm, i) => {
        const commit = arm === "w" ? merge : before;
        const first = arms[i - (i % 2)] === "w" ? "with" : "before";
        return { task, repeat: i + 1, first, setup: "current", commit, version: commit };
      }),
    );
    const got = ran.results(5).sort((a, b) => a.task.localeCompare(b.task) || Number(a.repeat) - Number(b.repeat)); // prettier-ignore
    const sorted = want.sort((a, b) => a.task.localeCompare(b.task) || a.repeat - b.repeat);
    expect(got).toMatchObject(sorted);
    expect(ran.reviews(5)).toHaveLength(8);
    expect(request).toMatchObject({ pr: 12, commit: merge, version: merge });
    expect(request.before).toEqual({ commit: before, version: before });
    const arms = (request.runs as { task: string; arm: string }[]).map((r) => r.task + r.arm[0]);
    expect(arms.join()).toBe("demob,demow,demow,demob,againw,againb,againb,againw");
    const [start, ...more] = comments(ran, 5);
    expect(start).toMatch(/\b8 runs\b/);
    expect(start).toMatch(/\$32(\.00)?(?!\.?\d)/);
    const body = result(ran, 5);
    expect(more).toEqual([body]);
    expect(body).toMatch(/^\**No clear change for the worse/);
    for (const name of ["demo", "again"]) {
      expect(cells(body, name)?.slice(0, 4), name).toEqual(["4/4 (4/4)", "0 (0)", "0 (0)", "$5.00 ($5.00)"]); // prettier-ignore
    }
    expect(cells(body, "Total")?.[3]).toBe("$10.00 ($10.00)");
    expect(body).toContain("#12");
    expect(body).not.toContain(ONE_RUN);
    expect(stateOf(ran, 5)).toBe("closed");
  });

  it("AC-4: an open, closed or missing PR, another branch, no harness file or an unknown title starts no session", () => {
    const says: Record<string, RegExp[]> = {
      open: [/#12\b/, /not (been )?merged|isn't merged|unmerged/i],
      closed: [/#12\b/, /not (been )?merged|isn't merged|unmerged/i],
      branch: [/#12\b/, /\bmain\b/],
      missing: [/#99\b/, /no (such )?(pull request|PR)\b|not a (pull request|PR)\b|not found/i],
      unmeasured: [/#12\b/, /harness/i],
      oldest: [/#12\b/, /no harness before/i],
      title: [/Eval: main/, /Eval: plain/, /Eval: #/],
    };
    expect(Object.keys(kinds.refused)).toEqual(Object.keys(says));
    for (const [name, texts] of Object.entries(says)) refused(kinds.refused[name] ?? [], texts);
    // Reopened with another title, it says why again.
    const said = comments(kinds.reopened, 5);
    expect(said, kinds.reopened.detail).toHaveLength(2);
    expect([said[1], stateOf(kinds.reopened, 5)]).toEqual([
      expect.stringMatching(/#99\b/),
      "closed",
    ]);
  });

  it("AC-4: a PR's result adds up both runs of a side, and is Worse only when both with it fail and both before passed", () => {
    const ran = kinds.worse;
    exits(ran, 0);
    expect(ran.sessions).toEqual([]);
    const body = result(ran, 5);
    expect(body).toMatch(/^\**Worse: demo\b/);
    expect(body.split("\n")[0]).not.toMatch(/again failed/);
    expect(cells(body, "demo")).toEqual(["2/4 (4/4)", "0 (0)", "0 (0)", "$4.00 ($7.00)", "10 (20)"]); // prettier-ignore
    expect(cells(body, "again")?.[0]).toBe("2/4 (2/2 (1 unknown))");
    expect(cells(body, "again")?.slice(3)).toEqual(["$3.00 ($3.50 (1 unknown))", "10 (30)"]);
    expect([rowsOf(body, "demo"), rowsOf(body, "again")]).toEqual([1, 1]);
    expect(body).toMatch(/(two|both|2) runs/i);
    expect(body).toContain("#12");
    expect(body).not.toContain(ONE_RUN);
    expect(stateOf(ran, 5)).toBe("closed");
    exits(kinds.fine, 0);
    expect(kinds.fine.sessions).toEqual([]);
    expect(result(kinds.fine, 5)).toMatch(/^\**No clear change for the worse/);
  });

  it("AC-4: a PR's or a plain request never becomes the last tested version", () => {
    const { main, ran } = kinds.last;
    exits(ran, 0);
    const body = result(ran, 5);
    expect(body).toContain(main.slice(0, 7));
    expect(body).toContain("2026-11-05");
    expect(cells(body, "demo")?.[3]).toBe("$3.50 ($3.50)");
  });

  it("AC-5: Eval: plain runs each task once with no harness, next to the last tested version, with no Worse line", () => {
    const { first, ran, request } = kinds.plain;
    exits(ran, 0);
    // `demo` passed before and fails now, and is not run again.
    expect(ran.sessions.map((s) => s.review)).toEqual([false, true, false, true]);
    for (const { review, dir } of ran.sessions) {
      if (review) continue;
      const files = ["CLAUDE.md", ".claude/settings.json", "scripts/handoffs.mjs"];
      expect(files.filter((path) => fs.existsSync(join(dir, path))), dir).toEqual([]); // prettier-ignore
    }
    const results = ran.results(5);
    expect(results).toMatchObject(["again", "demo"].map((task) => ({ task, setup: "plain" })));
    expect(ran.reviews(5)).toHaveLength(2);
    expect([request.setup, request.commit, request.version]).toEqual(["plain", undefined, undefined]); // prettier-ignore
    const [start, ...more] = comments(ran, 5);
    expect(start).toMatch(/\b(2|two) runs\b/i);
    expect(start).toMatch(/\$4(\.00)?(?!\.?\d)/);
    const body = result(ran, 5);
    expect(more).toEqual([body]);
    expect(body).toMatch(/no harness/i);
    expect(body).toContain(first.slice(0, 7));
    expect(cells(body, "demo")?.slice(0, 4)).toEqual(["0/2 (2/2)", "0 (0)", "0 (0)", "$2.50 ($3.50)"]); // prettier-ignore
    expect(cells(body, "again")?.[0]).toBe("2/2 (2/2)");
    expect(cells(body, "Total")?.[3]).toBe("$5.00 ($7.00)");
    expect(body).toContain(ONE_RUN);
    expect(body).not.toMatch(VERDICT);
    expect(body).not.toContain("Merged PRs");
    expect(stateOf(ran, 5)).toBe("closed");
  });

  it("AC-5: Eval: plain with no tested version says so", () => {
    const ran = kinds.plainFirst;
    exits(ran, 0);
    const body = result(ran, 5);
    expect(body).toMatch(/no harness/i);
    expect(body).toMatch(/\bfirst\b|nothing to compare|no (earlier|previous|tested)/i);
    expect(cells(body, "demo")?.slice(0, 4)).toEqual(["2/2", "0", "0", "$3.50"]);
    expect(body).not.toMatch(VERDICT);
  });

  it("AC-9: --install writes the service and the timer, once; --uninstall removes them", () => {
    const { clone, keyFile, modules, past, first, again, removed } = listener.install;
    expect(first.status, first.said).toBe(0);
    const service = (first.units["harness-eval.service"] ?? "").split("\n");
    const escaped = clone.replaceAll("%", "%%");
    const environment = `EnvironmentFile=-${keyFile}`;
    expect(service).toEqual(expect.arrayContaining(["Type=oneshot", environment]));
    // systemd takes the whole line as the folder, and would take quotes as part of it.
    expect(service).toContain(`WorkingDirectory=${escaped}`);
    const line = (key: string) => service.find((l) => l.startsWith(key)) ?? `no ${key} line`;
    expect(line("ExecStartPre=")).toMatch(/\bgit"? pull --ff-only origin main$/);
    const start = line("ExecStart=");
    expect(start).toContain(process.execPath);
    expect(start).toMatch(/scripts\/eval-requests\.mjs"?$/);
    // With a space in it, a path in a command line has to be quoted.
    if (start.includes(escaped)) expect(start).toContain(`"${escaped}/scripts/`);
    const text = service.join("\n");
    expect(text).toMatch(/\bTMPDIR=\/var\/tmp\b/);
    const path = /\bPATH=([^"\n]*)/.exec(text)?.[1]?.split(delimiter) ?? [];
    expect(path[0]).toBe(dirname(process.execPath));
    expect(path.slice(1).filter((dir) => dir.includes("node_modules")), modules).toEqual([]); // prettier-ignore
    expect(first.units["harness-eval.timer"]).toMatch(/^OnCalendar=\*:0\/5$/m);
    expect(first.units["harness-eval.timer"]).toMatch(/^WantedBy=timers\.target$/m);
    const calls = ["--user daemon-reload", "--user enable --now harness-eval.timer"];
    expect(first.calls).toEqual(expect.arrayContaining(calls));
    // It names the key file that is not there yet, and no key shows anywhere.
    expect(first.said).toContain(keyFile);
    for (const ran of [first, again]) {
      expect(JSON.stringify([ran.said, ran.units, ran.calls])).not.toContain("test-key");
    }
    expect(again.status, again.said).toBe(0);
    expect(again.units).toEqual(first.units);
    expect(again.changed).toEqual([past, past]);
    expect(removed.status, removed.said).toBe(0);
    expect(removed.units).toEqual({});
    expect(removed.calls.join("\n")).toMatch(/^--user disable\b.*harness-eval\.timer/m);
  });

  it("AC-9: --install without systemd, or from another branch, says why, exits 2 and writes no unit", () => {
    const { failing, missing, branch } = listener.install;
    for (const [ran, why] of [
      [failing, /bus|systemd/i],
      [missing, /systemctl|systemd/i],
      [branch, /\bmain\b/],
    ] as const) {
      expect(ran.status, ran.said).toBe(2);
      expect(ran.stderr.trim().split("\n"), ran.said).toHaveLength(1);
      expect(ran.stderr).toMatch(why);
      expect(ran.units).toEqual({});
    }
  });

  it("AC-9: a missing or empty key, or a box that does not start, refuses with the reason", () => {
    for (const passes of [listener.missing, listener.empty]) {
      refused(passes, [/ANTHROPIC_API_KEY|API key/i]);
    }
    refused(listener.noBox, [/setting up uid map: Permission denied/]);
  });

  it("AC-9: a started request whose key has gone stops as incomplete, with no session", () => {
    const { failed, ran } = listener.gone;
    expect([failed.sessions.length, stateOf(failed, 5)], failed.detail).toEqual([1, "open"]);
    exits(ran, 0);
    expect(ran.sessions).toHaveLength(1);
    incomplete(ran, /ANTHROPIC_API_KEY|API key/i);
  });

  it("AC-9: each session is boxed, gets a token and the relay instead of the key, and can't read the key file", () => {
    const tokens: string[] = [];
    for (const { ran, sessions, noted, written, home } of [listener.main, listener.plain]) {
      exits(ran, 0);
      // Beside its folder there is only the box's own: no patch with what a review leaves out.
      const base = expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/) as string;
      // The relay answers while the session runs, and refuses what it must not send on.
      const relayed = expect.toSatisfy((status) => status === 401 || status === 404) as number;
      const want = { boxed: true, got: ["ANTHROPIC_API_KEY"], beside: ["box"], base, relayed };
      expect(sessions, ran.detail).toMatchObject([want, want, want, want]);
      tokens.push(...sessions.map((s) => s.env.ANTHROPIC_API_KEY ?? ""));
      // In no variable, argument or file.
      expect(JSON.stringify(sessions)).not.toContain(KEY);
      expect(written).not.toContain(KEY);
      expect(noted.filter((line) => !line.startsWith("outside"))).toEqual([]);
      const folder = join(home, ".config/harness-eval");
      for (const { argv } of sessions) {
        const settings = JSON.parse(argv[argv.indexOf("--settings") + 1] ?? "null") as {
          sandbox: { filesystem: { denyRead: string[] }; credentials?: { envVars: object[] } };
          permissions: { deny: string[] };
        };
        expect(settings.sandbox.filesystem.denyRead).toContain(folder);
        expect(settings.permissions.deny).toContain(`Read(/${folder}/**)`);
        const denied = { name: "ANTHROPIC_API_KEY", mode: "deny" };
        expect(settings.sandbox.credentials?.envVars).toContainEqual(denied);
      }
    }
    expect(new Set(tokens).size).toBe(8);
    for (const token of tokens) expect(token.length).toBeGreaterThanOrEqual(16);
  });

  it("AC-9: the relay sends a message request on with the real key, without the token, and passes the answer back", async () => {
    const { got, seen } = await forwarded();
    expect([got?.status, got?.headers["retry-after"], got?.text]).toEqual([429, "7", "slow down"]);
    expect(seen.map((r) => `${r.method} ${r.url} ${r.body}`)).toEqual(["POST /v1/messages?beta=true one", "POST /v1/messages/count_tokens two", "POST /v1/messages "]); // prettier-ignore
    expect(seen[0]?.headers["anthropic-version"]).toBe("2023-06-01");
    const auth = seen.map((r) => [r.headers["x-api-key"], r.headers.authorization]);
    expect(auth).toEqual(Array(3).fill([KEY, undefined]));
    expect(JSON.stringify(seen)).not.toContain(TOKEN);
  });

  it("AC-9: the relay streams an answer as it comes", async () => {
    const want = { parts: ["first\n"], text: "first\nlast\n", type: "text/event-stream" };
    expect(await streamed()).toEqual(want);
  });

  it("AC-9: the relay answers 401 without the token, 404 to anything else, sending neither on, and 502 with no upstream", async () => {
    const { noToken = {}, other = {}, sent, down } = await turnedAway();
    expect(noToken).toEqual(Object.fromEntries(Object.keys(noToken).map((k) => [k, 401])));
    expect(other).toEqual(Object.fromEntries(Object.keys(other).map((k) => [k, 404])));
    expect([sent, down]).toEqual([{}, { status: 502 }]);
  });

  it("AC-9: eval-proxy runs its command with a new token and the relay's address, and exits with its status", () => {
    const ran = [program(env), program(env)].map((r) => {
      expect(r.status, r.stderr).toBe(7);
      expect(r.stdout).not.toContain(KEY);
      return JSON.parse(r.stdout) as { env: Record<string, string>; status: number; input: string };
    });
    for (const { env: got, status, input } of ran) {
      expect(got.ANTHROPIC_BASE_URL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(got.ANTHROPIC_API_KEY?.length).toBeGreaterThanOrEqual(16);
      expect(got.NO_PROXY?.split(",")).toEqual(expect.arrayContaining(["example.invalid", "127.0.0.1"])); // prettier-ignore
      expect(got.no_proxy?.split(",")).toContain("127.0.0.1");
      expect([401, 404]).toContain(status);
      expect(input).toBe("from stdin");
    }
    expect(ran[0]?.env.ANTHROPIC_API_KEY).not.toBe(ran[1]?.env.ANTHROPIC_API_KEY);
    const missing = program(env, join(root, "no-such-command"));
    expect(missing.status, missing.stderr).toBeGreaterThan(0);
    expect(missing.stderr.trim().split("\n"), missing.stderr).toHaveLength(1);
    expect(missing.stderr).toContain("no-such-command");
  });

  it("AC-9: importing eval-proxy runs nothing", () => {
    const marker = join(root, "proxy-ran");
    const code = "await import(process.argv[1]);";
    const args = ["--input-type=module", "-e", code, proxyScript, "touch", marker];
    const ran = spawnSync(process.execPath, args, { env, encoding: "utf8", timeout: 20_000 });
    expect([ran.status, ran.stdout, fs.existsSync(marker)], ran.stderr).toEqual([0, "", false]);
  });

  it("AC-9: every pnpm call of a pass runs in a box that can write only its run's temp folder", () => {
    for (const { ran, boxes, noted, tmp, home } of [listener.main, listener.plain]) {
      exits(ran, 0);
      expect(noted.filter((line) => line.startsWith("outside"))).toEqual([]);
      const used = boxes.filter(({ argv }) =>
        /\b(pnpm|claude)\b/.test(argv.slice(argv.indexOf("--") + 1).join(" ")),
      );
      expect(used.length, ran.detail).toBeGreaterThanOrEqual(8);
      for (const { argv, cwd } of used) {
        const flags = argv.slice(0, argv.indexOf("--"));
        const temp = join(tmp, relative(tmp, cwd).split(sep)[0] ?? "");
        const with3 = flags.map((flag, i) => [flag, flags[i + 1], flags[i + 2]].join(" "));
        const with2 = flags.map((flag, i) => [flag, flags[i + 1]].join(" "));
        expect(flags).toEqual(
          expect.arrayContaining(["--unshare-pid", "--new-session", "--die-with-parent"]),
        );
        expect(with3).toContain("--ro-bind / /");
        const emptyRun = with2.includes("--tmpfs /run") || with3.some((f) => f.startsWith(`--bind ${temp}/`) && f.endsWith(" /run")); // prettier-ignore
        expect(emptyRun, flags.join(" ")).toBe(true);
        const ownHome = with3.find((f) => f.startsWith("--bind ") && f.endsWith(` ${home}`));
        expect(ownHome ?? flags.join(" ")).toContain(`--bind ${temp}/`);
      }
    }
  });

  it("AC-9: no PATH entry brings the home folder or the key into the box", () => {
    const [bin, config] = [join(root, "bin"), join(root, ".config")];
    const key = join(config, "harness-eval/env");
    fs.mkdirSync(dirname(key), { recursive: true });
    fs.writeFileSync(key, "");
    const links = ["link-0", "link-1", "link-2"].map((name) => join(bin, name));
    for (const [i, link] of links.entries()) fs.symlinkSync([root, config, dirname(key)][i] ?? "", link); // prettier-ignore
    const gone = join(root, "no-such-folder");
    const PATH = [`${root}/`, `${config}/`, `${bin}/..`, ...links, gone, bin].join(delimiter);
    const given = [[join(root, "box-temp")], "true", [], { PATH }];
    const [made] = call<{ args: string[]; env: NodeJS.ProcessEnv }>("boxed", [given], join(repoRoot, "scripts/eval-box.mjs")); // prettier-ignore
    const shown = made?.args.filter((_, i, all) => all[i - 1] === "--ro-bind" && all[i] !== "/");
    expect(shown).toContain(bin);
    expect(shown?.filter((dir) => key.startsWith(`${fs.realpathSync(dir)}/`))).toEqual([]);
    // Code in the box could make a missing folder of `PATH`, and no git config of the host's counts.
    const kept = made?.env.PATH?.split(delimiter) ?? [];
    expect(kept).toContain(bin);
    expect(kept.filter((dir) => !fs.existsSync(dir))).toEqual([]);
    expect(made?.env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
  });

  it("AC-9: a link that boxed code leaves where the next box mounts something is gone", () => {
    const temp = join(root, "planted");
    const links = ["home/.local", "tmp/eval-x", "var-tmp/eval-x", "store"].map((path) => join(temp, "box", path)); // prettier-ignore
    for (const link of links) {
      fs.mkdirSync(dirname(link), { recursive: true });
      fs.symlinkSync("/oldroot/home", link);
    }
    call("boxed", [[[temp], "true", [], { PATH: "/usr/bin" }]], join(repoRoot, "scripts/eval-box.mjs")); // prettier-ignore
    const left = links.filter((link) => fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()); // prettier-ignore
    expect(left).toEqual([]);
  });

  it.skipIf(!canBox)(
    "AC-9: in the real box, no key file, no host process, and no write outside",
    () => {
      const home = fs.mkdtempSync(join(root, "boxed-home-"));
      const key = join(home, ".config/harness-eval/env");
      fs.mkdirSync(dirname(key), { recursive: true });
      fs.writeFileSync(key, `ANTHROPIC_API_KEY=${KEY}\n`);
      const outside = [join(root, "escaped"), join(home, "escaped")];
      const marker = "eval-host-marker";
      const args = ["-e", "setTimeout(() => {}, 60_000)", marker];
      const host = spawn(process.execPath, args, { stdio: "ignore" });
      const inBox = `cat "$1"; cat /proc/[0-9]*/cmdline | tr '\\0' ' ' | grep -c "$2"
      echo x > "$3"; echo x > "$4"; echo x > inside; cat inside`;
      const code = `const [box, copy, ...rest] = process.argv.slice(1);
      (await import(box)).useBox();
      const { withTemp, exec } = await import(copy);
      withTemp((temp) => console.log(String(exec(temp, "sh", ["-c", ...rest]).stdout)));`;
      const modules = ["eval-box.mjs", "eval-copy.mjs"].map((f) => join(repoRoot, "scripts", f));
      const pattern = `${marker.slice(0, -1)}[${marker.slice(-1)}]`;
      const script = [inBox, "sh", key, pattern, ...outside];
      const ran = spawnSync(
        process.execPath,
        ["--input-type=module", "-e", code, ...modules, ...script],
        { env: { ...env, HOME: home }, encoding: "utf8" },
      );
      host.kill();
      expect(ran.status, ran.stderr).toBe(0);
      // No key, a count of no process, and the file written inside.
      expect(ran.stdout.trim().split("\n"), ran.stderr).toEqual(["0", "x"]);
      expect(outside.filter((path) => fs.existsSync(path))).toEqual([]);
    },
  );

  it("AC-9: a link that a run leaves is not followed when the script writes there", () => {
    const { ran, targets, folders } = listener.links;
    expect(targets, ran.detail).toEqual(Array<string>(8).fill("untouched\n"));
    const own = ["README.md", "docs", join("docs", "x")];
    expect(folders, ran.detail).toEqual([own, own, own]);
    exits(ran, 0);
    expect(cells(result(ran, 5), "demo")?.[0]).toBe("2/2");
  });

  it("AC-10: docs/testing.md has the titles, the label, the command and who may open a request", () => {
    const text = fs.readFileSync(join(repoRoot, "docs/testing.md"), "utf8");
    for (const part of ["Eval: main", "Eval: #<pr>", "Eval: plain", "eval-request"]) {
      expect(text).toContain(part);
    }
    const command = /^.*gh issue create\b.*--label[ =]["']?eval-request\b.*$/m;
    expect(text.replaceAll("\\\n", " ")).toMatch(command);
    expect(text.replace(/\s+/g, " ")).toMatch(/only when the maintainer (has )?asked/i);
  });
});
