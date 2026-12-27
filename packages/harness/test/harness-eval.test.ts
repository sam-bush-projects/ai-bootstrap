import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";
import { lines, type Ran, type Result, type Setup } from "./fixtures/harness-eval/project.mjs";
import { makeTaskFile } from "./fixtures/harness-eval/repo.mjs";
import { scenarios } from "./fixtures/harness-eval/scenarios.mjs";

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
let root: string;

const read = (...path: string[]) => fs.readFileSync(join(...path), "utf8");
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env: gitEnv, encoding: "utf8" }).trim();
const exits = (ran: Ran, status: number) => expect(ran.status, ran.detail).toBe(status);
const saved = (ran: Ran, setup: Setup, task = "demo") => {
  const text = ran.files[`${task}-1-${setup}.json`];
  expect(text, ran.detail).toBeDefined();
  return JSON.parse(String(text)) as Result;
};
const both = (ran: Ran) => [saved(ran, "harness"), saved(ran, "plain")];
const verdicts = (ran: Ran) => ran.stdout.split("\n").filter((l) => /^(ok|fail) /.test(l));
let ran: Awaited<ReturnType<typeof scenarios>>;
let pair: (typeof ran)["pair"] & { ok: () => void };
let graded: (typeof ran)["graded"] & { ok: () => void };

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "eval-test-")));
  const tasks = makeTaskFile(root, [...HARNESS_FILES, HANDOFF, "app/README.md"], gitEnv, HIDDEN);
  ran = await scenarios(root, gitEnv, tasks);
  const { pairRan, gradedRan } = ran;
  pair = { ...ran.pair, ok: () => exits(pairRan, 0) };
  graded = { ...ran.graded, ok: () => exits(gradedRan, 0) };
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
    for (const { env } of sessions)
      expect(env).toEqual({ ANTHROPIC_API_KEY: "login", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" });
    // Nor does pnpm get an unknown variable or a token.
    expect(lines(join(pair.fake, "leaks"))).toEqual([]);
  });

  it("AC-2: the session can't read this repo, eval-runs or a hidden folder", () => {
    pair.ok();
    const argv = pair.sessions()[0]?.argv ?? [];
    const settings = JSON.parse(argv[argv.indexOf("--settings") + 1] ?? "null") as {
      sandbox: { filesystem: { denyRead: string[] } };
      permissions: { deny: string[] };
    };
    const hidden = [repoRoot, join(pair.work, "eval-runs")];
    for (const dir of [
      ...hidden,
      join(homedir(), "job-alerts"),
      join(homedir(), ".claude/projects"),
      join(root, "old/one"),
      join(root, "old/two"),
    ]) {
      expect(settings.sandbox.filesystem.denyRead).toContain(dir);
      expect(settings.permissions.deny).toContain(`Read(/${dir}/**)`);
    }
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

  it("AC-3: a commit that breaks the install is failed, and an unreachable registry an error", () => {
    exits(ran.install, 0);
    for (const result of both(ran.install)) {
      expect(result).toMatchObject({ outcome: "failed", success: false, check: "failed" });
      expect(result.reason).toMatch(/install/i);
      expect(result.hidden.passed).toEqual([]);
      expect(result.hidden.failed).toHaveLength(HIDDEN.length);
      expect(result.regressions).toEqual(["app/math.test.mjs: (did not run)"]);
    }
    exits(ran.unreachable, 2);
    expect(ran.unreachable.files).toEqual({});
  });

  it("AC-3: a commit that stops Vitest or a test file from loading is failed, not an error", () => {
    for (const broken of [ran.noVitest, ran.noLoad]) {
      exits(broken, 0);
      for (const result of both(broken)) {
        expect(result).toMatchObject({ outcome: "failed", success: false });
        for (const title of HIDDEN) expect(result.hidden.failed.join("\n")).toContain(title);
      }
    }
    expect(saved(ran.noVitest, "plain").regressions.join("\n")).toContain("(did not run)");
  });

  it("AC-5: check prints one ok line per valid task and never starts claude", () => {
    exits(ran.valid, 0);
    expect(verdicts(ran.valid).sort()).toEqual(["ok again", "ok demo"]);
    exits(ran.one, 0);
    expect(verdicts(ran.one)).toEqual(["ok demo"]);
    expect([ran.valid.sessions, ran.one.sessions]).toEqual([0, 0]);
  });

  it("AC-5: check names each bad task, exits 1 and still passes the valid one", () => {
    exits(ran.bad, 1);
    const found = verdicts(ran.bad);
    expect(found, ran.bad.detail).toHaveLength(5);
    expect(found).toContain("ok demo");
    for (const line of [
      "fail passes-before: passes on the starting commit: app/math.test.mjs: adds two numbers",
      "fail fails-after: fails on the merged commit: app/math.test.mjs: AC-2: triples a number",
      "fail red-check: pnpm check fails on the harness copy: fake pnpm: check failed",
      "fail needy-check: pnpm check fails on the plain copy: fake pnpm: check failed",
    ]) {
      expect(found).toContain(line);
    }
    expect(ran.bad.sessions).toBe(0);
  });
});
