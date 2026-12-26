---
spec: docs/specs/retro-collect-accuracy.md
---

# retro-collect-accuracy: handoff

## Plan

Reviewed 2026-12-26 by the main session.

AC → test map. All in `packages/harness/test/retro-collect.test.ts`, `describe("retro-collect-accuracy")`, fixture `accuracy.json`:

| AC   | Test                                                                                         | Before the fix |
| ---- | -------------------------------------------------------------------------------------------- | -------------- |
| AC-1 | a two-parent commit by a human counts in neither column and sets no `human fix`              | fails          |
| AC-1 | a one-parent human commit titled `Merge duplicate rows` counts as human, flagged `human fix` | passes (guard) |
| AC-2 | a cancelled run counts under CI runs but is not red                                          | fails          |
| AC-2 | `failure` and `timed_out` are both red and set `red CI`                                      | passes (guard) |
| AC-3 | a Dependabot commit after an agent commit counts in neither column, in any email case        | fails          |
| AC-4 | a backslash before a pipe in a title is escaped; the row has as many cells as the header     | fails          |
| AC-5 | live procedure, after merge                                                                  | n/a            |

Files, in order:

1. `packages/harness/test/fixtures/retro/accuracy.json` (new): the shape of `agent-author.json`, plus a top-level `parents: [{ "sha": … }]` on commits.
2. `packages/harness/test/retro-collect.test.ts`:
   - The new `describe`.
   - Make the `cells()` helper escape-aware: read `\` plus the next character as one unit, and keep cells raw. A lookbehind split would hide the bug. AC-4 counts cells on the raw row line, because `table()` drops extra cells.
   - learning-loop AC-1: only #102's red runs (2 → 1) and the totals line (2 → 1 red runs) change, as the spec's Decisions allow.
3. `packages/harness/test/fixtures/retro/README.md`: describe `accuracy.json` and `parents`; correct the `week.json` red counts.
4. `scripts/retro-collect.mjs`: `parents` in the `Commit` typedef; `cancelled` out of `RED`; a merge check and a bot check that `render()` applies before `isAgentCommit()`; `cell()` escapes `\` first; the header names this spec. Check runs on merge commits still count.
5. Docs: pointers in `docs/specs/learning-loop.md` Behaviour (commits and red runs, no criterion changed), the Specs list in `packages/harness/AGENTS.md`, an AC-5 row under Pending live procedures in `docs/setup.md`, and the retro line in `docs/harness-bootstrap-prompt.md`.

Answers to the plan's questions:

- The commit line of `learning-loop.md` Behaviour also gets a pointer, because merges and bots now contradict it.
- The bootstrap prompt gets its one-line edit: it carries lessons to new repositories.
- A merge or bot commit with a Claude trailer counts in neither column, as the spec's Behaviour says.
- Numbers from past retros are not comparable with the next one. The PR says so.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | in review | `claude/project-thread-2ibjkb` |     |

## Next session

No slice is left to build. `template-sync` ports this slice to the other repos, one thread per repo.

Start line: `Record the AC-5 live check of docs/specs/retro-collect-accuracy.md`, in a new session from latest main, after the PR merges.

Read: AC-5 in the spec and its row in `docs/setup.md`. Then record the result in both, and set the spec to `implemented`.

Lessons:

- A test helper that splits a table row on every `|` hides escaping bugs. Read `\` and the next character as one unit.
- job-alerts already leaves merges and cancelled runs out, so its port is mostly the bot and `\` fixes.
