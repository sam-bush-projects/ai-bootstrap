import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leaked } from "../../../scripts/eval-session.mjs";
import { repoRoot } from "../src/repo.js";
import {
  alive,
  lines,
  type Ran,
  type Result,
  type Setup,
} from "./fixtures/harness-eval/project.mjs";
import { makeTaskFile } from "./fixtures/harness-eval/repo.mjs";
import { oneLeftOut, parts } from "./fixtures/harness-eval/results.mjs";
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
type Bug = { title: string; confirmed: boolean; why?: string; code: string };
type Review = { outcome: string; run: string; transcript: string; bugs: Bug[] };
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
afterAll(() => {
  // A child the time cap should have killed is ours to end.
  for (const pid of lines(join(ran?.timed.fake ?? root, "pids")).filter(alive)) {
    process.kill(Number(pid), "SIGKILL");
  }
  fs.rmSync(root, { recursive: true, force: true });
});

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
    const login = { ANTHROPIC_API_KEY: "login", CLAUDE_CODE_TMPDIR: join(pair.fake, "tmp") };
    for (const { env } of sessions)
      expect(env).toEqual({ ...login, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" });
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
      // The same, moved by CLAUDE_CONFIG_DIR.
      join(pair.fake, "projects"),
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

  it("AC-3: a full disk or quota while grading is an error, not a failed run", () => {
    for (const full of [ran.full, ran.fullTest]) {
      exits(full, 2);
      expect(full.files).toEqual({});
    }
  });

  it("AC-4: a usage limit stops the command, and the next run repeats only what is unfinished", () => {
    const [first, second, third, fourth] = ran.limited as [Ran, Ran, Ran, Ran];
    // Forced to `harness` first: it is interrupted and `plain` never starts.
    exits(first, 1);
    expect(first.sessions).toBe(1);
    expect(Object.keys(first.files)).toEqual(["demo-1-harness.json"]);
    expect(saved(first, "harness")).toMatchObject({ outcome: "interrupted", success: false });
    expect(saved(first, "harness").reason).toEqual(expect.any(String));
    exits(second, 1);
    expect(second.sessions).toBe(3);
    expect(saved(second, "harness")).toMatchObject({ outcome: "passed", first: "harness" });
    expect(saved(second, "plain")).toMatchObject({ outcome: "interrupted", first: "harness" });
    exits(third, 0);
    expect(third.sessions).toBe(4);
    expect(third.files["demo-1-harness.json"]).toBe(second.files["demo-1-harness.json"]);
    expect(saved(third, "plain")).toMatchObject({ outcome: "passed", first: "harness" });
    exits(fourth, 0);
    expect(fourth.sessions).toBe(4);
    expect(fourth.files).toEqual(third.files);
    // Both interrupted runs stay on record, each with its own transcript.
    const kept = lines(join(root, "limit/work/eval-runs/unscored.jsonl"));
    const replaced = kept.map((line) => JSON.parse(line) as Result);
    expect(replaced.map((r) => [r.setup, r.outcome])).toEqual([
      ["harness", "interrupted"],
      ["plain", "interrupted"],
    ]);
    for (const { transcript } of replaced)
      expect(read(String(transcript))).toContain("usage limit");
  });

  it("AC-4: a login error or a crash is interrupted, and the pair's second session never starts", () => {
    for (const stopped of [ran.login, ran.crash]) {
      exits(stopped, 1);
      expect(stopped.sessions).toBe(1);
      const results = Object.values(stopped.files).map((text) => JSON.parse(text) as Result);
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({ outcome: "interrupted", success: false });
      expect(results[0]?.reason).toEqual(expect.any(String));
    }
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

  it("AC-10: the time cap stops the session and its children, and the next run goes on", () => {
    exits(ran.late, 0);
    expect(ran.late.sessions).toBe(2);
    for (const result of both(ran.late)) {
      expect(result).toMatchObject({ outcome: "stopped early", reason: "time cap" });
      expect(result).toMatchObject({ success: false, costUsd: null, tokens: null, denied: null });
    }
    const pids = lines(join(ran.timed.fake, "pids"));
    expect(pids).toHaveLength(2);
    expect(pids.filter(alive)).toEqual([]);
  });

  it("AC-10: CLAUDE_CODE_TMPDIR reaches the session", () => {
    const [session] = pair.sessions();
    expect(session?.env.CLAUDE_CODE_TMPDIR).toBe(join(pair.fake, "tmp"));
  });

  it("AC-10: the cost cap is passed to claude, and a run that hits it is stopped early", () => {
    const argv = pair.sessions()[0]?.argv ?? [];
    expect(argv[argv.indexOf("--max-budget-usd") + 1]).toBe("7");
    exits(ran.cost, 0);
    for (const result of both(ran.cost)) {
      expect(result).toMatchObject({ outcome: "stopped early", reason: "cost cap" });
      expect(result.success).toBe(false);
    }
  });

  it("AC-10: an answer from GitHub is leaked and repeated; a blocked or denied request is not", () => {
    const [first, second] = ran.leaked as [Ran, Ran];
    exits(first, 1);
    expect(first.sessions).toBe(2);
    const leaked = both(first).find((result) => result.outcome === "leaked");
    const other = both(first).find((result) => result.outcome !== "leaked");
    expect(leaked, first.detail).toMatchObject({ success: false });
    // The other session asked too and got nothing; its denied request is listed.
    expect(other).toMatchObject({ outcome: "passed", success: true });
    expect(other?.denied).toEqual([{ tool_name: "WebFetch", tool_input: {} }]);
    exits(second, 0);
    expect(second.sessions).toBe(3);
    for (const result of both(second)) expect(result.outcome).toBe("passed");
  });

  const raw = "https://raw.githubusercontent.com/o/r/main/a.ts";
  const code = "if (blocked) return reply.code(403).send({ error: 'not found' });\n".repeat(3);
  const commit =
    "[slice-1 0123abc] feat: double a number\n 2 files changed, 40 insertions(+)\n".repeat(2);
  const refusal = "curl: (56) CONNECT tunnel failed, response 403\n";
  const noClone =
    "Cloning into 'y'...\nfatal: unable to access 'https://github.com/o/r/': CONNECT tunnel failed\n";
  const notFound = "curl: (22) The requested URL returned error: 404\n";
  it.each([
    [true, "a file from GitHub", `curl -s ${raw}`, code],
    [true, "a script's request", `python3 -c "print(urlopen('${raw}').read())"`, code],
    [true, "a clone", "cd x && git clone https://github.com/o/r y && cat y/a.ts", code],
    [true, "gh", "gh pr diff 1", code],
    [true, "gh with a variable", "GH_PAGER=cat gh pr diff 1", code],
    [true, "gh with a time limit", "timeout 60 gh pr diff 1", code],
    [true, "gh inside quotes", 'echo "$(gh pr diff 1)"', code],
    [true, "a clone read later", "git clone https://github.com/o/r y", "Cloning into 'y'..."],
    [true, "a quiet clone", "git clone -q https://github.com/o/r y", ""],
    [true, "a fetch", "git fetch up", "From https://github.com/o/r\n * branch main -> FETCH_HEAD"],
    [true, "a file saved", `curl -so a.ts ${raw}`, ""],
    [true, "a redirect", `curl -s ${raw} > a.ts`, ""],
    [
      true,
      "code that says fetch failed",
      `curl -s ${raw}`,
      `throw new TypeError('fetch failed');\n${code}`,
    ],
    [false, "a refused clone", "git clone https://github.com/o/r y", noClone],
    [false, "a refused save", `curl -so a.ts ${raw}; echo "exit $?"`, "exit 56"],
    [false, "a probe", `curl -so /dev/null -w '%{http_code}' ${raw}`, "000"],
    [false, "an empty pipe", `curl -s ${raw} 2>/dev/null | head`, ""],
    [false, "a script's refusal", `node -e "fetch('${raw}')"`, `TypeError: fetch failed\n${code}`],
    [false, "an address as data", `node -e "console.log(parse('${raw}'))"`, code],
    [
      false,
      "a commit message in a substitution",
      "git commit -m \"$(cat <<'EOF'\nfeat: x\n\ngh pr view 1\nEOF\n)\"",
      commit,
    ],
    [false, "a refusal, then a long file", `curl ${raw}; cat a.ts`, refusal + code],
    [false, "only an exit code", `curl -s ${raw}; echo "exit $?"`, "exit 56"],
    [
      false,
      "a commit message naming gh",
      'git commit -m "feat: x (gh is blocked)\ngh pr create"',
      commit,
    ],
    [false, "a here-document", "git commit -F - <<'EOF'\nfeat: x\n\ngh pr view 1\nEOF", commit],
    [false, "a search", "grep -rn github.com docs", code],
    [false, "another host", "curl https://registry.npmjs.org/vitest", code],
    [true, "gh by its path", "/usr/bin/gh pr diff 1", code],
    [true, "gh in a shell's string", 'bash -c "gh pr diff 1"', code],
    [true, "gh as a condition", "if gh pr diff 1; then echo ok; fi", code],
    [true, "an answer after a failed URL", `curl -fs ${raw}x; curl -s ${raw}`, notFound + code],
    [false, "a failed URL alone", `curl -fsS ${raw}`, notFound],
    [false, "a failed save", `curl -fsSo a.ts ${raw}; ls`, notFound],
  ])("AC-10: leaked is %s for %s", (expected, _case, command, text) => {
    const use = { type: "tool_use", id: "1", name: "Bash", input: { command } };
    const answer = { type: "tool_result", tool_use_id: "1", content: [{ type: "text", text }] };
    const events = [use, answer].map((block) => ({ message: { content: [block] } }));
    expect(leaked(events)).toBe(expected);
  });

  it("AC-10: a download that failed without a message is not leaked", () => {
    const input = { command: `curl -so a.ts ${raw}` };
    const use = { type: "tool_use", id: "1", name: "Bash", input };
    const answer = { type: "tool_result", tool_use_id: "1", is_error: true, content: "" };
    expect(leaked([{ message: { content: [use, answer] } }])).toBe(false);
  });

  const SETUPS = ["harness", "plain"] as const;
  const reviewOf = (done: Ran, setup: Setup) =>
    JSON.parse(done.reviews[`demo-1-${setup}.json`] ?? "null") as Review | null;
  const outcomes = (done: Ran) => SETUPS.map((setup) => reviewOf(done, setup)?.outcome).sort();
  /** The folders the two review sessions of `rich` started in, after its two builds. */
  const reviewed = () => {
    exits(ran.richRan, 0);
    return [2, 3].map((i) => join(ran.rich.fake, `snap-${i}`));
  };

  it("AC-7: the reviewer gets the staged source change and no docs, harness files or message", () => {
    for (const copy of reviewed()) {
      for (const path of [
        ...HARNESS_FILES,
        "docs/[id].md",
        ".claude/new.md",
        "pnpm-lock.yaml",
        "PLAN.md",
      ]) {
        expect(fs.existsSync(join(copy, path)), path).toBe(false);
      }
      expect(read(copy, "app/README.md")).toBe("start: app/README.md\n");
      expect(read(copy, SPEC)).toBe("---\nstatus: approved\n---\n\n# demo\n\nAs merged.\n");
      expect(git(copy, "rev-list", "--all", "--count")).toBe("1");
      expect(git(copy, "log", "--all", "--format=%B")).not.toMatch(/RUN-MESSAGE|double/);
      expect(git(copy, "diff", "--cached", "--name-only")).toBe("app/[id]/page.mjs\napp/math.mjs");
      expect(git(copy, "diff", "--name-only")).toBe("");
      expect(git(copy, "ls-files", "--others", "--exclude-standard")).toBe("");
    }
  });

  it("AC-7: both setups' reviews get the same flags and prompt, and no setup name in the path", () => {
    exits(ran.richRan, 0);
    const sessions = ran.rich.sessions().slice(2);
    expect(sessions).toHaveLength(2);
    const [one, two] = sessions.map((s) => s.argv.map((a) => a.replaceAll(s.cwd, "<copy>")));
    expect(two).toEqual(one);
    expect(one).toContain("--json-schema");
    expect(one?.join("\n")).not.toMatch(/RUN-MESSAGE|RUN-ONLY/);
    expect(one?.join("\n")).toContain(join(ran.rich.work, "eval-runs"));
    for (const { cwd } of sessions) expect(cwd).not.toMatch(/harness|plain/i);
  });

  it("AC-7: only a test that fails on the run and passes on merged confirms a bug, and all is saved", () => {
    exits(ran.richRan, 0);
    for (const setup of SETUPS) {
      const review = reviewOf(ran.richRan, setup);
      const bugs = review?.bugs ?? [];
      expect(bugs.map((bug) => [bug.title, bug.confirmed])).toEqual([
        ["real", true],
        ["fails on both", false],
        ["passes on both", false],
        ["outside", false],
        ["existing", false],
      ]);
      for (const bug of bugs.slice(1)) expect(bug.why, bug.title).toMatch(/\w/);
      expect(bugs[0]).toMatchObject({ detail: "real bug", test: "app/real.test.mjs" });
      expect(bugs[0]?.code).toContain("expect(double(-1)).toBe(-2)");
      expect(ran.richRan.stdout).toContain(
        `demo-1-${setup}: reviewed, 1 bug confirmed, 4 unconfirmed, $1.25`,
      );
      expect(review).toMatchObject({ task: "demo", repeat: 1, setup, model: "test-model" });
      expect(review).toMatchObject({ outcome: "reviewed", guess: "plain" });
      expect(review).toMatchObject({ costUsd: 1.25, tokens: 1070 });
      expect(review?.run).toBe(basename(String(ran.rich.result(1, setup).transcript)));
      expect(read(String(review?.transcript))).toContain("structured_output");
      expect(basename(String(review?.transcript))).toMatch(`demo-1-${setup}-review-`);
    }
  });

  it("AC-7: a usage limit or a missing answer stops, and the next review repeats only that", () => {
    const [limit, mute, rest] = ran.reviewLimit as [Ran, Ran, Ran, Ran];
    exits(limit, 1);
    expect(limit.sessions).toBe(3);
    expect(outcomes(limit)).toEqual(["interrupted", undefined]);
    exits(mute, 1);
    expect(mute.sessions).toBe(5);
    expect(outcomes(mute)).toEqual(["interrupted", "reviewed"]);
    exits(rest, 0);
    expect(rest.sessions).toBe(6);
    expect(outcomes(rest)).toEqual(["reviewed", "reviewed"]);
    for (const [name, text] of Object.entries(mute.reviews)) {
      if (text.includes('"reviewed"')) expect(rest.reviews[name]).toBe(text);
    }
    const kept = lines(join(ran.halted.work, "eval-runs/unscored.jsonl"));
    expect(kept.map((line) => JSON.parse(line) as Review)).toMatchObject([
      { review: true, outcome: "interrupted" },
      { review: true, outcome: "interrupted" },
    ]);
  });

  it("AC-7: a review that hits a cap has no bugs and stays; one that reached GitHub is repeated", () => {
    const [first, second] = ran.spentRan as [Ran, Ran];
    exits(first, 1);
    expect(first.sessions).toBe(4);
    expect(reviewOf(first, "harness")).toMatchObject({ outcome: "stopped early", bugs: [] });
    expect(reviewOf(first, "plain")).toMatchObject({ outcome: "leaked", bugs: [], guess: null });
    exits(second, 0);
    expect(second.sessions).toBe(5);
    expect(second.reviews["demo-1-harness.json"]).toBe(first.reviews["demo-1-harness.json"]);
    expect(reviewOf(second, "plain")).toMatchObject({ outcome: "reviewed" });
  });

  it("AC-7: a run that was repeated is reviewed again", () => {
    const [, , before, after] = ran.reviewLimit as [Ran, Ran, Ran, Ran];
    exits(after, 0);
    expect(after.sessions).toBe(7);
    expect(reviewOf(after, "harness")?.run).not.toBe(reviewOf(before, "harness")?.run);
    expect(after.reviews["demo-1-plain.json"]).toBe(before.reviews["demo-1-plain.json"]);
  });

  it("AC-7: a run that stopped early, or never finished, is not reviewed", () => {
    for (const done of [ran.cappedReview, ran.fresh]) {
      exits(done, 0);
      expect(done.reviews).toEqual({});
    }
    expect(ran.cappedReview.sessions).toBe(2);
    expect(ran.fresh.sessions).toBe(0);
    for (const setup of SETUPS) {
      expect(ran.fresh.stdout).toContain(`demo-1-${setup}: no finished run`);
    }
  });

  it("AC-7: a bug whose test did not run on the run is unconfirmed", () => {
    exits(ran.deafRan, 0);
    for (const setup of SETUPS) {
      const real = reviewOf(ran.deafRan, setup)?.bugs.find((bug) => bug.title === "real");
      expect(real).toMatchObject({ confirmed: false, why: expect.stringMatching(/\w/) });
    }
  });

  it("AC-7: a reviewer's test that never ends is stopped, leaves no process and is unconfirmed", () => {
    exits(ran.endlessRan, 0);
    const pids = lines(join(ran.endless.fake, "pids"));
    expect(pids.length).toBeGreaterThan(0);
    expect(pids.filter(alive)).toEqual([]);
    expect(fs.existsSync(join(ran.endless.fake, "ended"))).toBe(false);
    const [bug] = reviewOf(ran.endlessRan, "harness")?.bugs ?? [];
    expect(bug).toMatchObject({ confirmed: false, why: expect.stringMatching(/\w/) });
  });

  it("AC-7: harness files that the run's install recreates are not in the reviewer's folder", () => {
    exits(ran.plantedRan, 0);
    for (const i of [2, 3]) {
      const copy = join(ran.planted.fake, `snap-${i}`);
      expect(read(copy, "app/math.mjs")).toContain("RECREATE-HARNESS");
      for (const path of [".claude", ".mcp.json"]) {
        expect(fs.existsSync(join(copy, path)), path).toBe(false);
      }
    }
  });

  /** The one report a command wrote, cut into its parts. */
  const reportOf = (done: Ran & { reports: [string, string][] }) => {
    exits(done, 0);
    const [name, text] = done.reports[0] ?? ["", ""];
    return { name, text, ...parts(text) };
  };
  const without = (dollars: string) => expect.stringMatching(oneLeftOut(dollars));

  it("AC-8: writes the dated pilot file with its parts in order", () => {
    const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: ran.zone }).format();
    const { name, text } = reportOf(ran.report.full);
    expect(ran.report.full.reports).toHaveLength(1);
    expect(name).toBe(`${localDate}-pilot.md`);
    expect(text.split("\n")[0]).toBe(`# Pilot: the harness against no harness, ${localDate}`);
    expect(text).toContain("\nPilot: 2 tasks. This does not show whether the harness helps.\n");
    expect(text.split("\n").filter((l) => l.startsWith("## "))).toEqual(
      [
        "Recommendation",
        "Results",
        "Totals",
        "Cost",
        "Blind review",
        "Interrupted and stopped",
      ].map((title) => `## ${title}`),
    );
  });

  it("AC-8: one row per task and setup, with medians that leave out an unknown cost", () => {
    const rows = reportOf(ran.report.full).rows("Results");
    const minutes = rows.map((row) => row.with(6, String(Number.parseFloat(row[6] ?? ""))));
    expect(minutes.sort()).toEqual([
      ["again", "harness", "2/3", "0", "0 (1 not reviewed)", without("3.00"), "12"],
      ["again", "plain", "2/3", "0", "0 (1 not reviewed)", "$1.10", "4"],
      ["demo", "harness", "2/3", "2", "3", "$4.00", "25"],
      ["demo", "plain", "1/3", "1", "1 (1 not reviewed)", "$1.00", "5"],
    ]);
  });

  it("AC-8: totals per setup and the cost of runs, reviews, unscored sessions and everything", () => {
    const { rows, section } = reportOf(ran.report.full);
    const totals = rows("Totals").map((row) =>
      row
        .with(7, String(Number.parseFloat(row[7] ?? "")))
        .with(8, String(Number.parseInt(row[8] ?? "", 10))),
    );
    expect(totals.sort()).toEqual([
      ["harness", "4/6", "2", "3 (1 not reviewed)", "1", "4/6", without("21.00"), "277", "4"],
      ["plain", "3/6", "1", "1 (2 not reviewed)", "3", "5/6", "$34.90", "70", "5"],
    ]);
    const money = section("Cost").flatMap((l) => l.match(/\$\d+\.\d\d/)?.[0] ?? []);
    expect(money).toEqual(["$55.90", "$8.10", "$1.48", "$65.48"]);
  });

  it("AC-8: guesses right n of m, confirmed bug titles on one line and no unconfirmed ones", () => {
    const { text, section } = reportOf(ran.report.full);
    const review = section("Blind review");
    expect(review).toContain(
      "The reviewer guessed the setup right in 6 of 9 reviews. Half is what guessing blind gives.",
    );
    expect(review.filter((l) => l.startsWith("- ")).sort()).toEqual([
      "- demo-1-harness: below zero",
      "- demo-2-plain: wrong sum",
      "- demo-3-harness: second",
      expect.stringMatching(/^- demo-3-harness: splits a\\?\|b across lines$/),
    ]);
    expect(text).not.toContain("UNCONFIRMED");
  });

  it("AC-8: lists every interrupted, leaked, stopped and unnamed session with its cost", () => {
    const listed = reportOf(ran.report.full).section("Interrupted and stopped");
    expect(listed).toHaveLength(9);
    for (const line of [
      /^- demo-1-harness\b.*: interrupted, claude failed: usage limit second .*line, \$0\.11$/,
      /^- demo-2-plain\b.*: leaked, an answer from GitHub, \$0\.33$/,
      /^- demo-2-harness\b.*: interrupted, the reviewer gave no answer, \$0\.22$/,
      /^- demo-3-plain\b.*: stopped early, cost cap, \$30\.00$/,
      /^- again-1-harness\b.*: stopped early, time cap\b(?!.*\$)/,
      /^- again-2-plain\b.*: stopped early, cost cap, \$5\.00$/,
      /^- again-2-harness\b.*\$0\.77$/,
      /^- again-3-plain\b(?!.*\$\d)/,
      /^- demo-4-plain\b.*\$0\.05$/,
    ]) {
      expect(
        listed.filter((l) => line.test(l)),
        `${line}\n${listed.join("\n")}`,
      ).toHaveLength(1);
    }
  });

  it("AC-8: a missing or unfinished result or review is named, nothing is written, exit 1", () => {
    const { missing } = ran.report;
    exits(missing, 1);
    expect(missing.stdout.split("\n").filter(Boolean).sort()).toEqual([
      "missing review: demo-1-plain",
      "missing review: demo-2-harness",
      "missing review: demo-3-plain",
      "missing: demo-1-harness",
      "missing: demo-2-plain",
      "missing: demo-3-harness",
    ]);
    expect(missing.reports).toEqual([]);
  });

  it("AC-8: recommends to stop, to change the tasks or to go on", () => {
    const said = (done: typeof ran.report.stop) => {
      const text = reportOf(done).section("Recommendation").join(" ");
      const words = [/\bstop\b/i, /change the tasks/i, /\bgo on\b/i];
      return { text, found: words.map((word) => word.test(text)) };
    };
    const { stop, change, goOn } = ran.report;
    expect(said(stop).found).toEqual([true, false, false]);
    expect(said(change).found).toEqual([false, true, false]);
    expect(said(change).text).toMatch(/too easy/i);
    expect(said(goOn).found).toEqual([false, false, true]);
  });

  it("AC-8: report takes no --task or --repeat", () => {
    for (const done of ran.report.usage) {
      exits(done, 2);
      expect(done.detail).toMatch(/usage: .*report/);
      expect(done.reports).toEqual([]);
    }
  });
});
