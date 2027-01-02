// stop-check (Stop).
// On a dirty tree, runs `pnpm check` and blocks the stop once if it fails.
// A clean tree, or a stop that was already blocked once, is allowed.
// The handoff stop, the first one after a usage-watch warning: a failing check
// does not block it, and a reply that does not name the limit is blocked once.
// Anything that goes wrong (no git, no pnpm, a timeout) counts as no check: it warns
// and allows, but the handoff stop's reminder still comes.
// Blocks per stop: 1 (AGENTS.md Limits). stop_hook_active lets the second stop through.
import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { block, isMain, readInput, warn } from "./lib/protocol.mjs";
import { claimHandoffStop, namesLimit } from "./lib/usage.mjs";

/** The repository root: two levels above this file. */
const root = resolve(import.meta.dirname, "../..");
/** Below the 300 s timeout in .claude/settings.json, so the hook can still warn. */
const CHECK_TIMEOUT_MS = 270_000;
/** How many lines of check output the block reason carries. */
const TAIL_LINES = 30;

/**
 * Runs `pnpm check` with stdout and stderr in one file, so the output keeps its
 * order.
 * @returns {{ status: number | null, output: string, error?: Error }}
 */
function runCheck() {
  const dir = mkdtempSync(join(tmpdir(), "stop-check-"));
  const logFile = join(dir, "check.log");
  try {
    const fd = openSync(logFile, "w");
    const { status, error } = spawnSync("pnpm", ["check"], {
      cwd: root,
      stdio: ["ignore", fd, fd],
      timeout: CHECK_TIMEOUT_MS,
    });
    closeSync(fd);
    const output = readFileSync(logFile, "utf8");
    return error ? { status, output, error } : { status, output };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Runs the check if the tree is dirty.
 * @returns {{ problem?: string, failed?: string, tail?: string }} `problem`: why
 *   it could not check. `failed`: the `check: FAILED at` line. Neither: it
 *   passed, or the tree is clean.
 */
function checkTree() {
  const status = spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });
  if (status.error || status.status !== 0) {
    const why = status.error ? status.error.message : (status.stderr ?? "").trim();
    return { problem: `stop-check skipped: git status failed: ${why}` };
  }
  if (status.stdout.trim() === "") return {};

  const check = runCheck();
  if (check.error)
    return { problem: `stop-check could not run pnpm check: ${check.error.message}` };
  if (check.status === 0) return {};

  const lines = check.output.trimEnd().split("\n");
  const failed =
    lines.findLast((l) => l.startsWith("check: FAILED at")) ??
    `check: FAILED at an unknown step (exit ${check.status})`;
  return { failed, tail: lines.slice(-TAIL_LINES).join("\n") };
}

/** @param {import("./lib/protocol.mjs").HookInput} input */
function stopCheck(input) {
  if (input.stop_hook_active === true) {
    warn(
      "stop-check already blocked this stop once, so it lets it through. " +
        "Run pnpm check before you hand over.",
    );
    return;
  }

  // Claimed before the check runs, so a slow or broken check can't keep it.
  const handoff = claimHandoffStop(input.session_id, Date.now() / 1000);
  const { problem, failed, tail } = checkTree();

  if (handoff && !namesLimit(input.last_assistant_message)) {
    // "stop-check," and not "stop-check:": with no check to report, no text reads "check:".
    const reason = [
      "stop-check, handoff stop: a usage limit is near. Name the usage limit to the human, " +
        "update the handoff (docs/handoffs/<slug>.md, Now: line) if a slice is in progress, " +
        "and stop.",
      problem,
      failed && `${failed}\nWrite this in the handoff; don't fix it now.`,
    ];
    block(reason.filter(Boolean).join("\n\n"));
  } else if (problem) {
    warn(problem);
  } else if (failed && handoff) {
    warn(`stop-check lets the handoff stop through, but pnpm check fails.\n${failed}`);
  } else if (failed) {
    block(
      `stop-check: the tree has uncommitted changes and pnpm check fails.\n${failed}\n\n` +
        `Last ${TAIL_LINES} lines of output:\n${tail}\n\n` +
        "Fix it and run pnpm check again before you stop.",
    );
  }
}

if (isMain(import.meta.url)) {
  try {
    stopCheck(await readInput());
  } catch (error) {
    warn(`stop-check failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
