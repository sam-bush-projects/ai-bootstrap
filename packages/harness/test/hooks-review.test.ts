import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { decision, preToolUse, runHook, stdoutJson } from "./hooks-helpers.js";

const TRANSCRIPT = join(import.meta.dirname, "fixtures/hooks/review-transcript.jsonl");

const PASSING =
  "## Review\n\n### Blocking\n\n- None\n\n### Should-fix\n\n- None\n\n### Status\n\ncomplete\n";
const BLOCKING = "## Review\n\n### Blocking\n\n- src/a.ts:1 a real bug\n\n### Status\n\ncomplete\n";
const PARTIAL = "## Review\n\n### Blocking\n\n- None\n\n### Status\n\npartial (hit maxTurns)\n";

describe("pre-push-review", () => {
  const tmpDirs: string[] = [];
  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A temp git repo on branch `feature` with one committed file and reviews ignored. */
  function makeRepo() {
    const dir = mkdtempSync(join(tmpdir(), "review-"));
    tmpDirs.push(dir);
    const git = (...args: string[]): string => {
      const r = spawnSync(
        "git",
        [
          "-c",
          "user.name=harness",
          "-c",
          "user.email=harness@example.invalid",
          "-c",
          "commit.gpgsign=false",
          ...args,
        ],
        { cwd: dir, env: cleanEnv(), encoding: "utf8" },
      );
      expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
      return r.stdout.trim();
    };
    git("init", "-q", "-b", "feature");
    writeFileSync(join(dir, ".gitignore"), ".claude/reviews/\n");
    writeFileSync(join(dir, "a.txt"), "one\n");
    git("add", ".gitignore", "a.txt");
    git("commit", "-q", "--no-verify", "-m", "baseline");
    return { dir, git };
  }

  const env = (dir: string): NodeJS.ProcessEnv => {
    const e: NodeJS.ProcessEnv = { ...cleanEnv(), CLAUDE_PROJECT_DIR: dir };
    delete e.AI_BOOTSTRAP_HOOKS;
    delete e.AI_BOOTSTRAP_REVIEW_GATE;
    return e;
  };

  const push = (dir: string, command = "git push origin feature") =>
    decision(
      runHook("review-gate", preToolUse({ tool_name: "Bash", tool_input: { command } }, dir), {
        cwd: dir,
        env: env(dir),
      }),
    );

  const record = (dir: string, report: string | undefined, extra: Record<string, unknown> = {}) =>
    runHook(
      "review-record",
      {
        session_id: "test",
        transcript_path: "/dev/null",
        cwd: dir,
        hook_event_name: "SubagentStop",
        agent_type: "reviewer",
        agent_id: "agent-1",
        ...(report === undefined ? {} : { last_assistant_message: report }),
        ...extra,
      },
      { cwd: dir, env: env(dir) },
    );

  const records = (dir: string): string[] => {
    const reviews = join(dir, ".claude/reviews");
    return existsSync(reviews) ? readdirSync(reviews) : [];
  };

  it("AC-1: git push origin feature is denied with no record, naming the short tree hash", () => {
    const { dir, git } = makeRepo();
    expect(records(dir)).toEqual([]);
    const tree = git("rev-parse", "feature^{tree}");

    const result = push(dir);
    expect(result.denied, result.output).toBe(true);
    expect(result.reason).toMatch(/^review-gate: denied: no passing in-session review/);
    expect(result.reason).toContain(tree.slice(0, 7));
  });

  it("AC-2: a passing review records the working tree; the push is allowed after committing exactly those files and after a message-only amend", () => {
    const { dir, git } = makeRepo();
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n");
    writeFileSync(join(dir, "b.txt"), "new file\n");

    const result = record(dir, PASSING);
    expect(result.status, decision(result).output).toBe(0);
    expect(result.stdout.trim()).toBe("");

    const files = records(dir);
    expect(files).toHaveLength(1);
    const data = JSON.parse(
      readFileSync(join(dir, ".claude/reviews", files[0]!), "utf8"),
    ) as Record<string, unknown>;
    expect(files[0]).toBe(`${String(data.tree)}.json`);
    expect(data.head).toBe(git("rev-parse", "HEAD"));
    expect(data.agent_id).toBe("agent-1");
    expect(typeof data.recorded_at).toBe("string");
    expect(Number.isNaN(Date.parse(String(data.recorded_at)))).toBe(false);

    // Not yet committed: the pushed tree is the old one, so the gate still denies.
    expect(push(dir).denied).toBe(true);

    git("add", "a.txt", "b.txt");
    git("commit", "-q", "--no-verify", "-m", "the reviewed change");
    expect(git("rev-parse", "HEAD^{tree}")).toBe(data.tree);
    const allowed = push(dir);
    expect(allowed.denied, allowed.output).toBe(false);
    expect(allowed.output).toContain("status 0");

    git("commit", "-q", "--no-verify", "--amend", "-m", "a better message");
    const again = push(dir);
    expect(again.denied, again.output).toBe(false);
    expect(again.output).toContain("status 0");
  });

  it("AC-3: blocking findings, a partial status and no report write no record and warn with the reason, exit 0", () => {
    const { dir } = makeRepo();
    writeFileSync(join(dir, "a.txt"), "changed\n");
    const cases: Array<[string | undefined, string]> = [
      [BLOCKING, "blocking findings"],
      [PARTIAL, "status partial"],
      [undefined, "no report found"],
    ];
    for (const [report, reason] of cases) {
      const result = record(dir, report);
      expect(result.status, reason).toBe(0);
      const out = stdoutJson(result);
      expect(out?.systemMessage, reason).toContain("review-record: not recorded");
      expect(out?.systemMessage, reason).toContain(reason);
      expect(records(dir), reason).toEqual([]);
    }
  });

  it("AC-8: with no report in last_assistant_message, the last SubagentHandback in the transcript supplies it", () => {
    const { dir } = makeRepo();
    writeFileSync(join(dir, "a.txt"), "changed\n");

    const result = record(dir, "Report delivered through the handback.", {
      agent_transcript_path: TRANSCRIPT,
    });
    expect(result.status, decision(result).output).toBe(0);
    expect(result.stdout.trim()).toBe("");
    expect(records(dir)).toHaveLength(1);
  });
});
