---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# context-budget: a size cap on what every session loads, and an earlier handoff

## Problem

Every session and every subagent loads `AGENTS.md` through `CLAUDE.md`. It grew from 4 KB to 32 KB (about 8,000 tokens) in eight days, and 45 of 153 commits changed it. A slice runs the main session and three or four subagents, so it loads about 32,000 tokens of `AGENTS.md` copies before any work, and more when a skill or agent tells the model to `Read` the file it already has. About half of the file is human setup, known gaps and hook internals that most tasks never need. Nothing stops it growing, and nothing tells a session to hand off before its context is crowded. The maintainer, and every project that copies the template, needs a lean start and an early handoff.

## Scope

**In:**

- A size cap on root `AGENTS.md`, as an `AGENTS.md` Limits row, checked in `pnpm check`. It ratchets down slice by slice.
- No skill or agent tells the model to read `AGENTS.md` as a file: it is already in context.
- Detail that only some tasks need moves to path-scoped rules in `.claude/rules/` (loaded only when the session touches matching files) or to `docs/setup.md` (human steps). `AGENTS.md` keeps a one-line pointer per moved section.
- A handoff threshold in `AGENTS.md` Sessions, and `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` in `.claude/settings.json` so auto-compaction fires early and the existing "summarized mid-slice → handoff and end" rule takes over.

**Out:** (each item says where it goes instead)

- Porting to job-alerts and Portfolio → template-sync ports, one thread per repo, after this merges.
- Package `AGENTS.md` files → not loaded at startup (no `CLAUDE.md` imports them); no cap now.
- Which repositories a claude.ai project clones into each thread → a project setting, a human choice.
- Measuring context use in `retro-collect` → not possible from git and PR data (session-per-slice, Out).
- MCP tool definitions → Claude Code defers MCP tools by default (tool search), so `.mcp.json` costs almost nothing at startup.

## Behaviour

- `checkContextBudget()` in `packages/harness/src/context-budget.ts` reads the `AGENTS.md size` row from `AGENTS.md` Limits (bytes) and fails when root `AGENTS.md` is larger: `context-budget: AGENTS.md is <n> bytes, cap <cap> (AGENTS.md Limits)`. A missing row fails with `context-budget: AGENTS.md Limits has no "AGENTS.md size" row`.
- It fails a skill (`.claude/skills/*/SKILL.md`) or agent (`.claude/agents/*.md`) line that tells the model to read `AGENTS.md` as a file (`Read AGENTS.md`, `` Read `AGENTS.md` ``). A pointer to its sections stays allowed: `AGENTS.md (in context): Limits, Boundaries`.
- It fails a `.claude/rules/*.md` file without a non-empty `paths:` list, or with a glob that matches no tracked file.
- Cap values by slice: 33,000 (slice 1, today's size), 24,000 (slice 3), 16,000 (slice 4, about 4,000 tokens).
- Sessions adds: end at a handoff when the slice's PR is open, after any compaction, or when the context passes half the window. `.claude/settings.json` sets `env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` to `"50"`; cloud project threads don't apply repo settings, so the `AGENTS.md` rule is the one that holds there.

## Acceptance criteria

- **AC-1:** Given an `AGENTS.md` larger than its `AGENTS.md size` Limits row, when `checkContextBudget()` runs, then it returns `context-budget: AGENTS.md is <n> bytes, cap <cap> (AGENTS.md Limits)`; with no row it returns the missing-row error; on the repo's own `AGENTS.md` it returns no errors. — `packages/harness/test/context-budget.test.ts`
- **AC-2:** Given a skill or agent file with a line `Read AGENTS.md` (or `` Read `AGENTS.md` ``), when `checkContextBudget()` runs, then it returns an error naming the file and line; on the repo's own skills and agents it returns none. — `packages/harness/test/context-budget.test.ts`
- **AC-3:** Given `.claude/rules/`, when `checkContextBudget()` runs, then every rule file has a non-empty `paths:` list whose globs each match a tracked file, a fixture without `paths:` fails, and each `AGENTS.md` section whose detail moved names its rule file. — `packages/harness/test/context-budget.test.ts`
- **AC-4:** Given `AGENTS.md` and `.claude/settings.json`, when the test reads them, then Sessions names the three handoff triggers (PR open, compaction, half the window), Limits has a `Auto-compact threshold` row of `50%`, and `env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` is `"50"` (and `checkGuardrails()` accepts it). — `packages/harness/test/context-budget.test.ts`
- **AC-5 (live procedure):** Given a local session on main after slice 3, when a human runs `/context` at the first prompt, then Memory files show `AGENTS.md` and no `.claude/rules/` file; after asking the session to read `.claude/hooks/merge-guard.mjs`, `/context` lists `.claude/rules/hooks.md`. Record both token counts. — results recorded below after merge.
- **AC-6:** Given main after slice 4, when `pnpm check` runs, then the `AGENTS.md size` row is at most `16000` and `checkContextBudget()` passes. — `packages/harness/test/context-budget.test.ts`

## Slices

| #   | ACs        | What ships                                                                                                                                                                 | Est. core lines |
| --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2 | Walking skeleton: `checkContextBudget()` in `pnpm check`, the Limits row at 33,000, and the skill and agent lines that re-read `AGENTS.md` rewritten.                      | 180             |
| 2   | AC-4       | Handoff threshold in Sessions, the Limits row, the settings `env` value and its `checkGuardrails()` case.                                                                  | 90              |
| 3   | AC-3, AC-5 | Hooks and Guardrails detail (known gaps, launcher, sandbox side effects) moves to `.claude/rules/hooks.md` and `guardrails.md`; cap to 24,000.                             | 350             |
| 4   | AC-6       | Pull requests, Connected tools and Learning loop human steps move to `docs/setup.md` or `.claude/rules/pr.md`; Architecture map loses rows Claude can `ls`; cap to 16,000. | 350             |

Slices 3 and 4 are mostly moved lines, which count twice (deletion and addition). They stay separate so each PR moves one area and its tests.

## Open questions

- Existing approved specs pin text in `AGENTS.md` (for example pre-push-review AC-9 and merge-main-before-push AC-4 read "Known gaps" from the Hooks section). Moving that text changes where those tests look. → default: this spec's approval covers re-pointing those tests at the rule file; their criteria keep their numbers and meaning, and each changed test is listed in the slice's PR under Risks.
- Do cloud threads in a claude.ai project load `.claude/rules/`? → default: assume yes (rules are memory, not settings); AC-5 checks it locally, and a cloud thread checks it once with `/context` or by asking for a rule's content. If not, the moved text stays reachable by path from the `AGENTS.md` pointer.
- Cap value. → default: 16,000 bytes (about 4,000 tokens, half of today). 12,000 is possible but would cut rules the agents use every task.
- Auto-compact at 50%. → default: 50. Lower wastes window on short tasks; higher lets the context crowd before the handoff rule fires.
- **Proposed deviation, not confirmed by the product owner** (2026-12-23, slice 2): `.claude/settings.json` also sets `autoCompactWindow` to `300000`, so sessions should compact near 150K tokens. Why: Claude Code's docs say the override is a percentage of the auto-compact window, and that setting it on native 1M models outside cloud sessions raises that window from 400K to 1M. So 50 alone should compact near 500K, later than the default (about 367K). The numbers come from the docs, not a live session. No criterion or test covers this key. → default: keep it. To decline, delete the key, this item and the window note in the `Auto-compact threshold` Limits row.
- **Proposed deviation, not confirmed by the product owner** (2026-12-23, slice 3): the cap after slice 3 is 27,500 bytes, not 24,000. Why: the Hooks and Guardrails sections held about 9,400 of the 32,995 bytes, and the short versions every task needs take about 2,700, so `AGENTS.md` ends at about 26,400. Reaching 24,000 means cutting sections that belong to slice 4. The 16,000 target (AC-6) also needs more than slice 4 lists. → default: keep 27,500 until slice 4 and settle the final cap in that slice.

## Decisions

Product-owner decisions, dated.

- 2026-12-17: Approved by the product owner, with every open question at its default: approval covers re-pointing existing tests at the rule files (listed under Risks in each PR); assume cloud threads load `.claude/rules/` and verify once; cap 16,000 bytes; auto-compact at 50%.

## Dependencies

- session-per-slice (handoff files, the summarized-context rule).
- slice-sizing (`scripts/core-lines.mjs` Limits reader, reused for the new row).

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
