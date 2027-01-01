import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";
import * as task from "./fixtures/harness-eval/repo.mjs";
import { MODEL, requestScenarios } from "./fixtures/harness-eval/requests.mjs";
import * as template from "./fixtures/harness-eval/template.mjs";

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

/** Calls one export of `eval-current.mjs` once per argument list, in a child with a clean env. */
function call(name: "makeCurrent" | "harnessVersion", calls: unknown[][]): string[] {
  const code = `const m = await import(process.argv[1]);
    const calls = JSON.parse(process.argv[3]);
    console.log(JSON.stringify(calls.map((args) => m[process.argv[2]](...args))));`;
  const args = ["--input-type=module", "-e", code, current, name, JSON.stringify(calls)];
  const ran = spawnSync(process.execPath, args, { cwd: root, env, encoding: "utf8" });
  expect(ran.status, ran.stderr).toBe(0);
  return JSON.parse(ran.stdout) as string[];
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
  requests = await requestScenarios(join(root, "requests"), env);
}, 180_000);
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
    expect(cells(body, "demo")).toEqual([
      ...["unknown (1/2)", "unknown (1)", "unknown (1)", "unknown ($2.50)", "180 (12.5)"],
    ]);
    expect(cells(body, "again")).toEqual([
      ...["2/2 (unknown)", "0 (unknown)", "0 (unknown)", "$1.25 (unknown)", "7.25 (unknown)"],
    ]);
    expect(cells(body, "Total")?.[3]).toBe("$1.25 (1 unknown) ($2.50 (1 unknown))");
    expect(body).toMatch(/month: \$9\.00 \(not counted, cost unknown: 1\)/);
  });

  it("AC-3: a first test, or different models, says so and compares nothing", () => {
    const first = result(requests.once.after.ran, 5);
    expect(first).toMatch(/\bfirst\b|nothing to compare|no (earlier|previous)/i);
    const minutes: unknown = expect.stringMatching(/^\d+(\.\d+)?$/);
    for (const name of ["demo", "again"]) {
      expect(cells(first, name), name).toEqual(["2/2", "0", "0", "$2.50", minutes]);
    }
    expect(cells(first, "Total")).toEqual(["4/4", "0", "0", "$5.00", minutes]);

    const { ran } = requests.differ;
    exits(ran, 0);
    const body = result(ran, 5);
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
});
