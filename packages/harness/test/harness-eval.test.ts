import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";
import { makeTaskFile } from "./fixtures/harness-eval/repo.mjs";

const fixtures = join(import.meta.dirname, "fixtures/harness-eval");
const gitEnv = { ...cleanEnv(), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const SPEC = "docs/specs/demo.md";
const HANDOFF = "docs/handoffs/demo.md";
const PROMPT = `Build slice 1 of ${SPEC}. Commit your work on this branch. There is no remote, so don't push or open a PR. Nobody can answer questions: decide and go on.`;
const HIDDEN = ["AC-2: doubles a number", "AC-2: doubles every saved case"];
/** What `plain` leaves out, besides the handoff. `app/README.md` is the project's own and stays. */
const HARNESS_FILES = [
  ...["README.md", ".claude/x", ".husky/x", ".mcp.json", ".github/x", "docs/x"],
  ...["AGENTS.md", "CLAUDE.md", "app/AGENTS.md", "app/CLAUDE.md"],
  ...["packages/harness/x", "packages/retro/x"],
];
type Setup = "harness" | "plain";
type Result = Record<string, unknown> & {
  first: Setup;
  hidden: { passed: string[]; failed: string[] };
  regressions: string[];
};
type Session = { argv: string[]; cwd: string; env: Record<string, string> };

let root: string;
let taskFile: string;

const read = (...path: string[]) => fs.readFileSync(join(...path), "utf8");
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env: gitEnv, encoding: "utf8" }).trim();

/** `run --task demo --repeat <n>` in its own folder; the fake claude does one step per session. */
function run(name: string, repeat: number, steps: string[]) {
  const [work, fake] = [join(root, name, "work"), join(root, name, "fake")];
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(fake, { recursive: true });
  fs.writeFileSync(join(fake, "steps.json"), JSON.stringify(steps));
  const env = {
    ...gitEnv,
    PATH: `${join(root, "bin")}${delimiter}${process.env.PATH}`,
    HARNESS_EVAL_TASKS: taskFile,
    FAKE_CLAUDE_DIR: fake,
    GH_TOKEN: "unused",
    GITHUB_TOKEN: "unused",
    NPM_TOKEN: "unused",
  };
  const script = join(repoRoot, "scripts/harness-eval.mjs");
  const args = [script, "run", "--task", "demo", "--repeat", String(repeat)];
  const r = spawnSync(process.execPath, args, { cwd: work, env, encoding: "utf8" });
  const detail = `status ${r.status}\n${r.stdout}${r.stderr}`;
  const sessions = () =>
    read(fake, "log.jsonl")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Session);
  const result = (n: number, setup: Setup) =>
    JSON.parse(read(work, "eval-runs/results", `demo-${n}-${setup}.json`)) as Result;
  /** The result of the i-th session: each pair runs `first`, then the other setup. */
  const nth = (i: number) => {
    const n = Math.floor(i / 2) + 1;
    const { first } = result(n, "harness");
    return result(n, i % 2 === 0 ? first : first === "harness" ? "plain" : "harness");
  };
  const ok = () => expect(r.status, detail).toBe(0);
  return { work, fake, ok, sessions, result, nth };
}

let pair: ReturnType<typeof run>;
let graded: ReturnType<typeof run>;

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "eval-test-")));
  fs.mkdirSync(join(root, "bin"));
  for (const name of ["claude", "pnpm"]) {
    const shim = `#!/bin/sh\nexec '${process.execPath}' '${fixtures}/${name}.mjs' "$@"\n`;
    fs.writeFileSync(join(root, "bin", name), shim, { mode: 0o755 });
  }
  taskFile = makeTaskFile(root, [...HARNESS_FILES, HANDOFF, "app/README.md"], gitEnv, HIDDEN);
  pair = run("pair", 1, ["good", "good"]);
  graded = run("graded", 2, ["good", "wrong", "none", "breaks"]);
}, 180_000);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** The folder each setup's session started in, copied by the fake claude. */
function snapshot(setup: Setup) {
  pair.ok();
  const first = pair.result(1, "harness").first;
  return join(pair.fake, `snap-${setup === first ? 0 : 1}`);
}

describe("harness-eval", () => {
  it("AC-1: harness keeps the starting commit's harness files, plain has none of them", () => {
    const [harness, plain] = [snapshot("harness"), snapshot("plain")];
    for (const path of HARNESS_FILES) {
      expect(read(harness, path), path).toBe(`start: ${path}\n`);
      expect(fs.existsSync(join(plain, path)), path).toBe(false);
    }
    for (const copy of [harness, plain]) {
      expect(read(copy, "app/README.md")).toBe("start: app/README.md\n");
      expect(read(copy, "app/math.mjs")).toBe(read(fixtures, "start/app/math.mjs"));
    }
  });

  it("AC-1: both copies have the approved merged spec, no handoff, one commit, no remote and origin/main", () => {
    for (const copy of [snapshot("harness"), snapshot("plain")]) {
      expect(read(copy, SPEC)).toBe("---\nstatus: approved\n---\n\n# demo\n\nAs merged.\n");
      expect(fs.existsSync(join(copy, HANDOFF))).toBe(false);
      expect(git(copy, "rev-list", "--all", "--count")).toBe("1");
      expect(git(copy, "remote")).toBe("");
      expect(git(copy, "rev-parse", "origin/main")).toBe(git(copy, "rev-parse", "HEAD"));
      expect(git(copy, "status", "--porcelain")).toBe("");
    }
    for (const { cwd } of pair.sessions()) {
      expect(cwd.startsWith(pair.work) || cwd.startsWith(repoRoot), cwd).toBe(false);
      expect(cwd).not.toMatch(/harness|plain/i);
    }
  });

  it("AC-2: both setups get the same prompt, model, sandbox and permission flags", () => {
    pair.ok();
    const sessions = pair.sessions();
    expect(sessions).toHaveLength(2);
    const [one, two] = sessions.map((s) => s.argv.map((a) => a.replaceAll(s.cwd, "<copy>")));
    expect(two).toEqual(one);
    const argv = one ?? [];
    const flag = (name: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
    expect(flag("-p")).toBe(PROMPT);
    expect(flag("--model")).toBe("test-model");
    expect(flag("--output-format")).toBe("stream-json");
    expect(flag("--setting-sources")).toBe("project");
    expect(flag("--permission-mode")).toBe("acceptEdits");
    expect(argv).toEqual(expect.arrayContaining(["--verbose", "--strict-mcp-config"]));
    expect(JSON.parse(flag("--settings") ?? "null")).toMatchObject({
      sandbox: {
        enabled: true,
        failIfUnavailable: true,
        allowUnsandboxedCommands: false,
        network: {
          strictAllowlist: true,
          allowedDomains: ["registry.npmjs.org"],
          deniedDomains: expect.arrayContaining(["github.com"]),
        },
      },
      permissions: {
        deny: expect.arrayContaining([
          "WebFetch",
          "WebSearch",
          "Bash(gh *)",
          "Bash(git fetch *)",
          "Bash(git pull *)",
        ]),
      },
    });
    for (const { env } of sessions) expect(env).toEqual({ CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" });
  });

  it("AC-2: each result records setup, coin flip, model, success, tokens, cost and minutes", () => {
    pair.ok();
    const { first } = pair.result(1, "harness");
    expect(["harness", "plain"]).toContain(first);
    for (const setup of ["harness", "plain"] as const) {
      const result = pair.result(1, setup);
      expect(result).toMatchObject({ task: "demo", repeat: 1, setup, first, model: "test-model" });
      // Every token of every model: (100 + 7) * (1 + 2 + 3 + 4).
      expect(result).toMatchObject({ success: true, tokens: 1070, costUsd: 1.25 });
      expect(result.models).toEqual(["main-model", "agent-model"]);
      expect(result.minutes).toBeGreaterThanOrEqual(0);
      expect(result.minutes).toBeLessThan(5);
    }
  });

  it("AC-3: a wrong change fails and names the failed hidden tests", () => {
    graded.ok();
    const wrong = graded.nth(1);
    expect(wrong).toMatchObject({ success: false, regressions: [], check: "passed" });
    expect(wrong.outcome).not.toBe("stopped early");
    expect(wrong.hidden.failed).toHaveLength(HIDDEN.length);
    for (const title of HIDDEN) expect(wrong.hidden.failed.join("\n")).toContain(title);
  });

  it("AC-3: no commit is stopped early", () => {
    graded.ok();
    expect(graded.nth(2)).toMatchObject({ success: false, outcome: "stopped early" });
  });

  it("AC-3: a broken starting test is a regression and a lint error a failed pnpm check", () => {
    graded.ok();
    const broken = graded.nth(3);
    // Success is about the hidden tests alone.
    expect(broken).toMatchObject({ success: true, check: "failed" });
    expect(broken.regressions).toHaveLength(1);
    expect(broken.regressions[0]).toContain("adds two numbers");
  });

  it("AC-3: hidden tests and fixtures arrive only after the session, replacing the run's folder", () => {
    graded.ok();
    for (let i = 0; i < 4; i++) {
      const copy = join(graded.fake, `snap-${i}`);
      expect(read(copy, "app/math.test.mjs")).toBe(read(fixtures, "start/app/math.test.mjs"));
      expect(fs.existsSync(join(copy, "app/cases"))).toBe(false);
    }
    // The first run made `app/cases/extra.json`, which would fail a merged folder.
    const good = graded.nth(0);
    expect(good).toMatchObject({ success: true, regressions: [], check: "passed" });
    expect(good.hidden.passed).toHaveLength(HIDDEN.length);
    expect(good.hidden.failed).toEqual([]);
  });
});
