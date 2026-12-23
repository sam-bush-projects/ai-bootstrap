---
spec: docs/specs/context-budget.md
---

# context-budget: handoff

## Plan

Approved 2026-12-17 by Sam, with every question at its recommended default.

All automated criteria are tested in `packages/harness/test/context-budget.test.ts`, `describe("context-budget")`. The checker is `checkContextBudget(root)` in `packages/harness/src/context-budget.ts`. It reads the `AGENTS.md size` Limits row with `readLimit` from `scripts/core-lines.mjs` (reused, not copied). It runs in `pnpm check` through the harness Vitest run (real-repo assertions); `scripts/check.mjs` does not change.

| AC   | Asserts                                                                                                                                                                                              |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | Temp root over a cap of 100: exact `context-budget: AGENTS.md is <n> bytes, cap 100 (AGENTS.md Limits)` (n in UTF-8 bytes); no row: the missing-row error; under the cap: none; the real repo: none. |
| AC-2 | `Read AGENTS.md` in a skill and ``Read `AGENTS.md` `` in an agent: one error each, naming path and line. `AGENTS.md (in context): …` and package `AGENTS.md` reads pass. The real repo: none.        |
| AC-3 | Every `.claude/rules/*.md` has a non-empty `paths:` list whose globs match tracked files (`git ls-files`, `cleanEnv()`); bad fixtures fail; each moved section names its rule file.                  |
| AC-4 | Sessions names PR open, compaction and half the window; Limits `Auto-compact threshold` is `50%`; settings `env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` is `"50"`; `checkGuardrails()` accepts it.          |
| AC-5 | Live procedure after slice 3 merges; a row in `docs/setup.md`.                                                                                                                                       |
| AC-6 | The `AGENTS.md size` row is at most 16000 and the check passes.                                                                                                                                      |

Slices:

- **1 (AC-1, AC-2):** test file; checker (size cap; skill and agent lines matching `/\bread\s+`?AGENTS\.md\b/i`without`(in context)`); rewrite `planner.md`lines that read`AGENTS.md`and the Read first bullets of`add-package`, `implement-spec`, `open-pr`, `retro`, `write-spec` to `` `AGENTS.md`(in context): … ``; Limits row`AGENTS.md size`=`33000`(a plain integer:`readLimit`uses`parseInt`); `packages/harness/AGENTS.md` rows.
- **2 (AC-4):** test; a guardrails bad fixture with a numeric env value; `envProblems()` in `guardrails.ts`; settings `env`; Sessions bullet merged with the "summarized mid-slice" bullet; Limits row.
- **3 (AC-3, AC-5):** rule-file checks (`paths:` via `parseFrontmatter`, a small glob matcher, `git ls-files`); `.claude/rules/hooks.md` and `guardrails.md`; re-point pre-push-review AC-9, merge-main-before-push AC-4 and guardrails AC-8 tests (listed under Risks); cap 24000; `docs/setup.md` row for AC-5.
- **4 (AC-6):** `.claude/rules/pr.md`; human steps to `docs/setup.md`; trim the Architecture map (keep rows tests pin); re-point pr-loop, retro, mcp, setup-check, cross-pr-conflicts and foundation tests; cap 16000; spec `implemented`.

Answers (defaults):

1. The checker matches only the spec's literal forms (`Read AGENTS.md`, ``Read `AGENTS.md` ``); Read first bullets are rewritten by hand.
2. Slice 2: `checkGuardrails()` rejects only a present-but-wrong `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`; the AC-4 test requires the key.
3. Slice 3: the git-in-sandbox rules (no-track branch, push without `-u`, no `commit -a`, stash recovery) stay in `AGENTS.md` as a short list; only known gaps, launcher internals, unlock and cloud notes move.
4. If slice 2 runs past 33000 bytes, tighten the Sessions wording; don't raise the cap.

Risks: slice 2 has little headroom (about 450 bytes after slice 1); slices 3 and 4 edit other specs' tests (covered by the approval, listed under Risks); verify Claude Code's `.claude/rules` `paths:` frontmatter and settings `env` before slices 2 and 3.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | merged      | claude/project-thread-kch3dx | #61 |
| 2   | in review   | claude/project-thread-6jzyqi |     |
| 3   | not started |                              |     |
| 4   | not started |                              |     |

## Next session

Start line: `Build slice 3 of docs/specs/context-budget.md`, in a new session from latest main, after slice 2 merges.

Read: the spec, this file, `packages/harness/src/context-budget.ts`, `packages/harness/test/context-budget.test.ts`, and the Hooks and Guardrails sections of `AGENTS.md`.

Lessons:

- Every new Limits row needs a `LIMIT_PATTERNS` entry in `packages/harness/test/guardrails.test.ts` (guardrails AC-6), and its value in its Set in file: a `<Limit>: <value>` comment in code, the parsed value in JSON.
- `AGENTS.md` is 32,743 bytes after slice 2, with a cap of 33,000. #68 and #69 also edit it and were open when slice 2 was built; whichever merges last may have to trim. Slice 3 lowers the cap to 24,000, so measure from latest main first.
- Claude Code's docs (read 2026-12-23): `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` is a percentage of the auto-compact window, not of the model's context window. In local sessions on models with a native 1M window, setting it also raises the default window from 400K to 1M, so `50` alone compacts near 500K instead of near 367K. An `autoCompactWindow` in `.claude/settings.json` sets the window it applies to. That is outside AC-4; it was put to the human with slice 2's PR.
- The checker exempts any line containing `(in context)`; the reviewer noted it as a known gap.
- Before slice 3, verify in Claude Code's docs that `.claude/rules/*.md` files load by their `paths:` frontmatter.
