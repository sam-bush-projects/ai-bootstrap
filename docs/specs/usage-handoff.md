---
status: draft # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# usage-handoff: write the handoff before a usage limit stops the session

## Problem

A claude.ai subscription has a rolling 5-hour and a 7-day usage limit. When a session hits one, it stops mid-step: the plan, the slice state and the next action live only in its context, and the next agent has to rebuild them from the diff. The model never sees how close the limit is, so nothing tells it to hand off in time. The maintainer, and every project that copies the template, needs the session to write its handoff before the limit, and a handoff that is never more than one step old if the limit comes anyway.

## Scope

**In:**

- A project status line script that saves the session's `rate_limits` (which Claude Code gives only to the status line) to `.claude/usage.json`, git-ignored.
- A `usage-watch` hook that reads that file and, once the 5-hour or 7-day window passes a threshold, tells the model to finish its step, write the handoff and end the session.
- The threshold as an `AGENTS.md` Limits row.
- A rule in `AGENTS.md` Sessions: keep the handoff current after every finished step, and hand off at the usage threshold. It is the rule that holds where the hook does not run (cloud project threads).
- A `Now:` line in the handoff template's Next session: branch, uncommitted files, last `pnpm check` result, the next action.
- A handoff for a task without a spec (a CI fix, a retro): `spec: none`, Next session only.

**Out:** (each item says where it goes instead)

- Context-window handoffs (compaction, half the window) → context-budget slice 2. This spec adds a fourth trigger to that list.
- Waiting for the window to reset and continuing → Claude Code's own `autoContinueAtUsageLimit` setting, a human's choice.
- Committing or pushing the handoff at the threshold → stays a human ask (`AGENTS.md` Boundaries). The handoff file stays in the worktree, where the next local session finds it.
- Cloud project threads → they apply neither the repo's settings nor its status line; the Sessions rule covers them, and a project thread also copies the handoff to the project's shared files (a project instruction, not a repo rule).
- Porting to job-alerts and Portfolio → template-sync, one thread per repo, after each slice merges.
- API-key and gateway sessions (`rate_limits.spend_limit`) → not in v1; the hook ignores that window.

## Behaviour

- `.claude/settings.json` sets `statusLine` to `"$CLAUDE_PROJECT_DIR"/.claude/hooks/run.sh statusline`. `statusline.mjs` reads the status line JSON on stdin:
  - with `rate_limits.five_hour` or `rate_limits.seven_day`, it writes `.claude/usage.json`: `{"at": <epoch s>, "five_hour": {"used_percentage": n, "resets_at": t}, "seven_day": {…}}` (a window absent from the input is absent from the file), and prints `<model> · 5h 23% · 7d 41%`;
  - with no `rate_limits`, it leaves the file alone and prints `<model>`;
  - on bad input it prints nothing and exits 0. It never fails the status line.
- `usage-watch.mjs` runs on `UserPromptSubmit` and `PostToolUse` (every tool). It reads `.claude/usage.json` and the `Usage handoff threshold` row from `AGENTS.md` Limits (percent, default 85 if the row is missing). For each window whose `resets_at` is in the future and whose `used_percentage` is at or over the threshold, it prints hook JSON with `additionalContext`:
  `usage-watch: 5-hour limit at 87% (resets 2026-12-17 22:00 UTC). Finish the current step, update the handoff (docs/handoffs/<slug>.md, Now: line), tell the human, and end the session. Do not commit or push unless the human asked.`
- It warns once per session per window: it records `session_id` and the window's `resets_at` in `.claude/usage-warned.json` (git-ignored) and stays silent while both match. A new window (new `resets_at`) or a new session warns again.
- No file, an unreadable file, or all windows under the threshold: no output, exit 0. The hook fails open: it is a reminder, not a guard.
- `AGENTS.md` Sessions: "Keep the handoff current: update its `Now:` line after every finished step. Hand off and end at the usage threshold (`usage-watch`), as after a compaction."
- `checkHandoffs()` accepts `spec: none`: it then needs only a Next session section with a `Now:` line, and skips the slice checks.

## Acceptance criteria

- **AC-1:** Given status line JSON with `rate_limits.five_hour` (23.5, resets_at t) and no `seven_day`, when `statusline.mjs` runs in a temp project, then `.claude/usage.json` has `five_hour` with those values and no `seven_day`, and stdout is `<model> · 5h 24%`; with no `rate_limits` the file is not written and stdout is `<model>`; with `not json` stdin it exits 0 with empty stdout. — `packages/harness/test/usage-watch.test.ts`
- **AC-2:** Given `.claude/usage.json` with `five_hour` at 87 (resets in an hour) and a Limits row of 85, when `usage-watch.mjs` runs with a `PostToolUse` input, then stdout is hook JSON whose `additionalContext` starts `usage-watch: 5-hour limit at 87%`; a second run with the same `session_id` prints nothing; a run with another `session_id` warns again; at 84, with `resets_at` in the past, with no file, or with a corrupt file, it prints nothing and exits 0. — `packages/harness/test/usage-watch.test.ts`
- **AC-3:** Given `.claude/settings.json`, `.gitignore` and `AGENTS.md`, when the test reads them, then `statusLine.command` runs `run.sh statusline`, `usage-watch` is registered on `UserPromptSubmit` and on `PostToolUse` with an empty or `*` matcher, `.gitignore` ignores `.claude/usage.json` and `.claude/usage-warned.json`, Limits has a `Usage handoff threshold` row of `85`, and `checkGuardrails()` still passes. — `packages/harness/test/usage-watch.test.ts`
- **AC-4:** Given `AGENTS.md` and `docs/handoffs/_template.md`, when the test reads them, then Sessions says to update the handoff after every finished step and to hand off at the usage threshold, and the template's Next session has a `Now:` line naming branch, uncommitted files, last check and next action. — `packages/harness/test/usage-watch.test.ts`
- **AC-5:** Given a handoff with `spec: none` and a Next session section with a `Now:` line, when `checkHandoffs()` runs, then it returns no errors; with `spec: none` and no `Now:` line it returns `handoffs: docs/handoffs/<file>: spec: none needs a Now: line in Next session`; handoffs with a real spec are checked as before. — `packages/harness/test/handoffs.test.ts`
- **AC-6 (live procedure):** Given a local session on a Pro or Max plan, with the Limits row set to `1` in an uncommitted edit, when the human sends any prompt, then the status line shows `5h n%`, `.claude/usage.json` exists, and on the next tool call the model gets the `usage-watch:` reminder, updates the handoff and ends. Restore the row afterwards. — results recorded below after merge.

## Slices

| #   | ACs                    | What ships                                                                                                                                   | Est. core lines |
| --- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-6 | Walking skeleton: status line script, `usage-watch` hook, their settings entries, the `.gitignore` lines and the Limits row; the live check. | 320             |
| 2   | AC-4, AC-5             | The Sessions rule, the template's `Now:` line, and `spec: none` handoffs in `checkHandoffs()`.                                               | 140             |

Slice 1 stays one slice: the hook has nothing to read without the status line, and the status line alone changes no behaviour.

## Open questions

- The project `statusLine` replaces a person's own status line from `~/.claude/settings.json` (project settings win). → default: ship it; a person who wants their own sets `statusLine` in `.claude/settings.local.json` and loses the warning, or calls `statusline.mjs` from their script. `docs/setup.md` says so.
- Threshold. → default: 85%. The 5-hour window moves fast near the end; 85 leaves room for one step and the handoff.
- Warn once, or again at 95%? → default: once per session per window. A second reminder adds context the session is short of.
- `PostToolUse` on every tool, or only `UserPromptSubmit`? → default: both. A long autonomous run gets no prompt for hours; the file read costs a few milliseconds.
- Does `statusLine.command` expand `$CLAUDE_PROJECT_DIR`? → default: assume yes, as hooks do; slice 1's plan checks the docs, and falls back to a path relative to the project root.

## Decisions

Product-owner decisions, dated.

- (none yet)

## Dependencies

- session-per-slice (handoff files, `checkHandoffs()`).
- context-budget slice 2 (the Sessions handoff-trigger bullet). Slice 2 here extends that bullet, so it is built after it; `AGENTS.md` is near its size cap, so the rule is one bullet.
- hooks (`run.sh` launcher).

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
