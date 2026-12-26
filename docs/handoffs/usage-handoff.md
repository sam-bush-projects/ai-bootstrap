---
spec: docs/specs/usage-handoff.md
---

# usage-handoff: handoff

## Plan

Reviewed 2026-12-26 by the main session. All tests are unit tier, in `packages/harness/test/`, under `describe("usage-handoff")`.

| AC           | Test                                                   |
| ------------ | ------------------------------------------------------ |
| AC-1 to AC-4 | `usage-watch.test.ts`                                  |
| AC-5, AC-9   | `handoffs.test.ts` (new in slice 2)                    |
| AC-6         | live, after slice 1 merges                             |
| AC-7, AC-8   | `handoffs-cli.test.ts` (new in slice 3, temp git repo) |
| AC-10        | `skills.test.ts`                                       |

Slice 1, in order:

1. Tests: `usage-watch.test.ts` (new); `hooks-helpers`, `hooks-config`, `hooks-launcher` and `guardrails` tests go from six hooks to seven and get the new Limits row. Tests always set `CLAUDE_PROJECT_DIR` to a temp dir, so they never write to the real checkout.
2. `.claude/hooks/lib/usage.mjs`: project dir (`CLAUDE_PROJECT_DIR`, else from the script's place), file paths, window list, window validation. `statusline.mjs` and `usage-watch.mjs` use it. The threshold comes from `readLimit()` in `scripts/core-lines.mjs`, default 85.
3. `run.sh` before `settings.json`: an unknown hook exits 2, which on `UserPromptSubmit` blocks every prompt. With no node, `statusline` prints nothing.
4. `usage-watch` stays silent and records nothing when the input has `agent_id`: a subagent can't hand off, and would use up the session's one warning. `.claude/usage-warned.json` is a map by session id, so parallel sessions don't make each other warn again. Expired entries are dropped.
5. Docs: `AGENTS.md` (18,000 bytes and 199 lines, both at the cap, so every added line replaces one), `.claude/rules/hooks.md`, `docs/setup.md`, `packages/harness/AGENTS.md`, the spec index.

Slice 2: `handoffs.ts` accepts `spec: none`; `_template.md` gets the `Now:` line; the Sessions rule is its own bullet (context-budget AC-4 needs one bullet with all its triggers). Room in `AGENTS.md`: shorten the Limits row "Review rounds with blocking findings before asking a human" (and its key in `guardrails.test.ts`), and join the `git commit -a` bullet to the `.env.*` one. With `spec: none`, a missing Next session section and an empty `Now:` give the same single error as a missing `Now:` line. A handoff with a real spec needs no `Now:` line.

Slice 3: `scripts/handoffs.mjs` (built-ins only), its `package.json` script, the `resume` skill, `SKILL_NAMES`. Print `all slices merged` when none is left and `Now: none` when there is no such line. Room in `AGENTS.md`: join the two Architecture map bullets on PR conflicts and template sync.

Slice 4: `cleanup:` lines and the stale-handoff check.

Settle with the human before slice 4:

- Deleting the handoffs of implemented specs (six files, about 435 lines) puts the slice over the 600 cap. Recommended: delete them first, in a docs-only PR.
- PRs are squash-merged, so a merged branch's tip is almost never in `origin/main` and the spec's rule misses it.
- The spec's rule also lists local `main` and a fresh worktree with no commits. Recommended: leave out `main`, and ask before removing a worktree.
- session-per-slice keeps a handoff after its spec is implemented, and its AC-1 test needs its own. This spec deletes it.

## Slices

| #   | State       | Branch                         | PR   |
| --- | ----------- | ------------------------------ | ---- |
| 1   | merged      | `claude/project-thread-5xw4mb` | #111 |
| 2   | in review   | `claude/project-thread-69vea4` |      |
| 3   | not started |                                |      |
| 4   | not started |                                |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 3 of docs/specs/usage-handoff.md`, in a new session from latest main.

Now: branch: a new one from origin/main once slice 2 is merged; nothing uncommitted; last `pnpm check` passed; next action: set slice 2's row to merged, then write slice 3's failing tests (AC-7, AC-10).

Read: the spec, this plan, `packages/harness/src/handoffs.ts`, `packages/harness/test/skills.test.ts` and `docs/handoffs/_template.md`.

Lessons:

- Claude Code 2.1.358 sets `CLAUDE_PROJECT_DIR` for the status line command (tested live), though its docs don't say so.
- The status line is blank until the folder is trusted.
- The reminder's "Do not commit or push unless the human asked" is older than approval-rules, where an approved spec covers commits. Sam was asked on 2026-12-26 whether to change it; until Sam answers, the spec's words stand.
- `AGENTS.md` is 17,635 bytes and 199 lines after slice 2: about 360 bytes left, but no line.
- A `Now:` line starts its line and has its text on the same line. `checkHandoffs()` requires it only with `spec: none`, so `pnpm handoffs` must cope with a real-spec handoff that has none.
