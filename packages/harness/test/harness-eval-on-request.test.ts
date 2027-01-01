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
    expect(more).toEqual([]);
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
    expect(comments(ran, 5)).toHaveLength(1);
    expect(stateOf(ran, 5)).toBe("closed");
  });

  it("AC-2: a version already tested with the same model starts no session and links that result", () => {
    const { again, unmeasured, otherModel } = requests.main;
    for (const [ran, issue] of [[again, 9] as const, [unmeasured, 10] as const]) {
      exits(ran, 0);
      expect(ran.sessions, `#${issue}`).toHaveLength(4);
      expect(comments(ran, issue).join("\n")).toMatch(/\/issues\/5\b/);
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
});
