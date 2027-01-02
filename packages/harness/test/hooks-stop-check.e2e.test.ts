import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { copyRepo, type RepoCopy } from "../src/sandbox.js";
import { decision, runHook, stdoutJson, type HookResult } from "./hooks-helpers.js";

/** Stop input, as Claude Code sends it. */
function stopInput(cwd: string, stopHookActive: boolean, extra: object = {}) {
  return {
    session_id: "test",
    transcript_path: "/dev/null",
    cwd,
    hook_event_name: "Stop",
    stop_hook_active: stopHookActive,
    ...extra,
  };
}

/** Formatted and lint-clean, but fails typecheck. */
const TYPE_ERROR = 'export const x: number = "a";\n';
/** Formatted, so the check passes with it. */
const NOTE = "# Note\n\nA new file that makes the tree dirty.\n";

let repo: RepoCopy | undefined;
afterEach(() => {
  repo?.cleanup();
  repo = undefined;
});

/** A copy of the repo with a clean git baseline. */
function cleanRepo(options?: Parameters<typeof copyRepo>[0]): RepoCopy {
  const copy = copyRepo(options);
  for (const args of [
    ["init", "-q"],
    ["add", "-A"],
    ["commit", "-q", "--no-verify", "-m", "baseline"],
  ]) {
    const r = copy.git(args);
    expect(r.status, `git ${args.join(" ")}: ${r.output}`).toBe(0);
  }
  expect(copy.git(["status", "--porcelain"]).output.trim()).toBe("");
  return copy;
}

/** The copy's own environment: its hooks never read the real checkout's warnings. */
function hookEnv(copy: RepoCopy): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...cleanEnv(), CLAUDE_PROJECT_DIR: copy.dir };
  delete env.AI_BOOTSTRAP_HOOKS;
  return env;
}

/** `hookEnv` with only git and node on the PATH: a real node folder may hold pnpm too. */
function noPnpmEnv(copy: RepoCopy): NodeJS.ProcessEnv {
  const bin = join(copy.dir, "node_modules/tmp-bin");
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, "node"));
  return { ...hookEnv(copy), PATH: `${bin}:/usr/bin:/bin`, HARNESS_NODE: join(bin, "node") };
}

const stop = (copy: RepoCopy, active: boolean, extra: object = {}, env = hookEnv(copy)) =>
  runHook("stop-check", stopInput(copy.dir, active, extra), {
    root: copy.dir,
    cwd: copy.dir,
    env,
    timeout: 170_000,
  });

describe("hooks", () => {
  it("AC-11: (a) on a clean tree stop-check allows without running the check", () => {
    repo = cleanRepo();
    const result = stop(repo, false);
    expect(result.status, decision(result).output).toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain("check:");
    expect(stdoutJson(result)?.decision).toBeUndefined();
  });

  it("AC-11: (b) on a dirty tree with a failing check stop-check blocks with `check: FAILED at`", () => {
    repo = cleanRepo();
    writeFileSync(join(repo.dir, "packages/harness/src/tmp-bad.ts"), TYPE_ERROR);
    const result = stop(repo, false);
    expect(result.status, decision(result).output).toBe(0);
    const out = stdoutJson(result);
    expect(out?.decision, decision(result).output).toBe("block");
    expect(out?.reason).toContain("check: FAILED at");
  });

  it("AC-11: (c) with stop_hook_active: true stop-check allows with a warning", () => {
    repo = cleanRepo();
    writeFileSync(join(repo.dir, "packages/harness/src/tmp-bad.ts"), TYPE_ERROR);
    const result = stop(repo, true);
    expect(result.status, decision(result).output).toBe(0);
    const out = stdoutJson(result);
    expect(out?.decision, decision(result).output).toBeUndefined();
    expect(out?.systemMessage).toMatch(/^hooks: warning:/);
  });

  it("AC-11: (d) on a dirty tree with a passing check stop-check allows", () => {
    repo = cleanRepo({ tests: "one" });
    writeFileSync(join(repo.dir, "docs/tmp-note.md"), NOTE);
    const result = stop(repo, false);
    expect(result.status, decision(result).output).toBe(0);
    expect(stdoutJson(result)?.decision, decision(result).output).toBeUndefined();
  });
});

describe("usage-warning", () => {
  const NAMED = "Stopping here: the 5-hour limit is near.";
  const UNNAMED = "The script runs the checks in order.";
  const reply = (last_assistant_message: string, session_id = "test") => ({
    session_id,
    last_assistant_message,
  });
  const badFile = (copy: RepoCopy) =>
    writeFileSync(join(copy.dir, "packages/harness/src/tmp-bad.ts"), TYPE_ERROR);
  const record = (copy: RepoCopy) => join(copy.dir, ".claude/usage-warned.json");

  /** Warns a session with the real usage-watch, near both limits if `both`. */
  function warnSession(copy: RepoCopy, session_id = "test", both = false) {
    const window = { used_percentage: 87, resets_at: Math.floor(Date.now() / 1000) + 3600 };
    const usage = { at: 1, five_hour: window, ...(both && { seven_day: window }) };
    writeFileSync(join(copy.dir, ".claude/usage.json"), JSON.stringify(usage));
    const input = { session_id, cwd: copy.dir, hook_event_name: "PostToolUse" };
    const result = runHook("usage-watch", input, {
      root: copy.dir,
      cwd: copy.dir,
      env: hookEnv(copy),
    });
    expect(result.stdout, decision(result).output).toContain("usage-watch:");
  }

  /** The stop's JSON output (`{}` for none), and everything it printed. */
  function outcome(result: HookResult) {
    const { output } = decision(result);
    expect(result.status, output).toBe(0);
    return { out: stdoutJson(result) ?? {}, output };
  }
  const blocked = (result: HookResult): string => {
    const { out, output } = outcome(result);
    expect(out.decision, output).toBe("block");
    return String(out.reason);
  };
  const allowed = (result: HookResult): string => {
    const { out, output } = outcome(result);
    expect(out.decision, output).toBeUndefined();
    return String(out.systemMessage ?? "");
  };

  it("AC-2: a warned session's first stop goes through a failing check, once", () => {
    repo = cleanRepo();
    warnSession(repo);
    badFile(repo);
    expect(blocked(stop(repo, false, reply(NAMED, "other")))).toContain("check: FAILED at");
    expect(allowed(stop(repo, false, reply(NAMED)))).toContain("check: FAILED at");
    expect(blocked(stop(repo, false, reply(NAMED)))).toContain("check: FAILED at");
  }, 600_000);

  it("AC-3: a reply that does not name the limit is blocked once, without a check on a clean tree", () => {
    repo = cleanRepo();
    warnSession(repo, "test", true);
    // With no pnpm, a check that did run would show in the reason.
    const env = noPnpmEnv(repo);
    const clean = stop(repo, false, reply(UNNAMED), env);
    expect(blocked(clean)).toMatch(/usage limit[\s\S]*handoff|handoff[\s\S]*usage limit/);
    expect(clean.stdout).not.toContain("check:");
    expect(clean.stdout).not.toContain("could not run pnpm check");
    // Two windows warned together give one handoff stop.
    allowed(stop(repo, false, reply(UNNAMED)));
    for (const [i, name] of ["USAGE LIMIT", "5-Hour Limit", "7-day limit"].entries()) {
      warnSession(repo, `named-${i}`);
      allowed(stop(repo, false, reply(`Near the ${name}.`, `named-${i}`)));
    }

    badFile(repo);
    warnSession(repo, "dirty");
    const reason = blocked(stop(repo, false, reply(UNNAMED, "dirty")));
    expect(reason).toContain("usage limit");
    expect(reason).toContain("check: FAILED at");
    expect(reason).toContain("don't fix it now");
    allowed(stop(repo, true, reply(UNNAMED, "dirty")));

    // A check that could not run: the reminder still comes, and says why.
    warnSession(repo, "no-pnpm");
    const noPnpm = blocked(stop(repo, false, reply(UNNAMED, "no-pnpm"), env));
    expect(noPnpm).toContain("usage limit");
    expect(noPnpm).toContain("could not run pnpm check");
  }, 600_000);

  it("AC-4: with no live warning on record, a failing check blocks as it does today", () => {
    repo = cleanRepo();
    badFile(repo);
    const past = Math.floor(Date.now() / 1000) - 3600;
    for (const text of [null, "{ not json", JSON.stringify({ test: { five_hour: past } })]) {
      if (text !== null) writeFileSync(record(repo), text);
      const reason = blocked(stop(repo, false, reply(UNNAMED)));
      expect(reason, String(text)).toContain("Fix it and run pnpm check again");
    }
  }, 600_000);

  it("AC-4: no last reply counts as naming the limit, and a blocked-once stop uses nothing up", () => {
    repo = cleanRepo();
    warnSession(repo, "empty");
    allowed(stop(repo, false, reply("", "empty")));
    badFile(repo);
    warnSession(repo);
    allowed(stop(repo, false));
    warnSession(repo, "active");
    allowed(stop(repo, true, reply(NAMED, "active")));
    expect(allowed(stop(repo, false, reply(NAMED, "active")))).toContain("check: FAILED at");
  }, 600_000);

  it("AC-6: with no pnpm on the PATH stop-check allows with a warning that names pnpm", () => {
    repo = cleanRepo();
    writeFileSync(join(repo.dir, "docs/tmp-note.md"), NOTE);
    const result = stop(repo, false, {}, noPnpmEnv(repo));
    expect(result.status, decision(result).output).toBe(0);
    const out = stdoutJson(result);
    expect(out?.decision, decision(result).output).toBeUndefined();
    expect(out?.systemMessage).toContain("could not run pnpm check: spawnSync pnpm ENOENT");
  });
});
