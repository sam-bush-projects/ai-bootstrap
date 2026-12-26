---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
---

# retro-collect-accuracy: count only real hand fixes and real CI failures

## Problem

`pnpm retro:collect` flags PRs that need no attention, so the maintainer's retro starts from the wrong list. In the two weeks to 2026-12-21, every `human fix` flag came from a merge commit, mostly GitHub's "Update branch" button, and 11 of 16 red runs were cancelled by a newer push (`docs/retros/2026-W51.md`). It also counts Dependabot's commits as human, and a `\` before a pipe in a title breaks the table. job-alerts already leaves merges and cancelled runs out.

## Scope

**In:** changes to `scripts/retro-collect.mjs`:

- merge commits are left out of the commit counts and the `human fix` flag;
- a cancelled run is not a red run;
- a bot author's commit is not a human commit;
- `\` is escaped before `|` in a table cell.

**Out:** (each item says where it goes instead)

- Telling an expected failure from a real one → the retro reads the log; the API has no such field.
- PRs closed without merging → the retro looks for them by hand.
- Re-counting past retros → past retro files are not edited.

## Behaviour

- **Merge commit:** a commit with two or more entries in the REST `parents` list. It counts in neither column and never sets `human fix`. A commit with no `parents` field is not a merge.
- **Red run:** conclusion `failure` or `timed_out`. A `cancelled` run still counts under CI runs.
- **Bot commit:** the author email ends with `[bot]@users.noreply.github.com`, ignoring case. It counts in neither column.
- **Cells:** `\` becomes `\\` first, then `|` becomes `\|`.
- The columns, the totals line and the exit codes do not change.

## Acceptance criteria

Test file: `packages/harness/test/retro-collect.test.ts`. Fixtures: `packages/harness/test/fixtures/retro/`.

- **AC-1:** Given a PR with one agent commit, then a merge commit (two `parents`) with a human author, when the collector runs, then its row shows 1 agent commit, 0 human commits and no `human fix` flag. Given a one-parent human commit titled `Merge duplicate rows` after an agent commit, then it counts as 1 human commit and the row is flagged `human fix`. — `retro-collect.test.ts`
- **AC-2:** Given a PR whose check runs are one `success` and one `cancelled`, then its row shows 2 CI runs, 0 red runs and no `red CI` flag. Given one `failure` and one `timed_out`, then it shows 2 red runs and the flag. — `retro-collect.test.ts`
- **AC-3:** Given a PR with an agent commit, then a commit by `49699333+dependabot[bot]@users.noreply.github.com`, then its row shows 1 agent commit, 0 human commits and no `human fix` flag. — `retro-collect.test.ts`
- **AC-4:** Given a PR titled `Escape a\|b`, then its Title cell is `Escape a\\\|b` and the row has as many cells as the header. — `retro-collect.test.ts`
- **AC-5 (live procedure):** After merge, run `pnpm retro:collect --since 2026-12-13` where `gh` is signed in. Expected: PRs 30, 46, 52 and 56 show 0 human commits and no `human fix` flag, and PR 53 shows 0 red runs. Results recorded below.

## Slices

| #   | ACs                          | What ships                                                         | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------ | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the four counting fixes and their fixture tests. | 180             |

## Open questions

Each has a default answer that applies if nobody answers.

- May the learning-loop AC-1 test change? Its `week.json` has a cancelled run, so #102 goes from 2 red runs to 1, and the totals line with it. → default: yes, for that expected number only. The wording of learning-loop AC-1 does not change; its Behaviour line on red runs gets a pointer to this spec.
- Should bot commits get their own column? → default: no. They need no retro.

## Decisions

- 2026-12-26: approved by Sam with every default: the expected red-run number for #102 (and the totals line) in the learning-loop AC-1 test may change, and bot commits get no column of their own.

## Dependencies

- learning-loop (implemented): the collector and its fixtures.
- agent-commits (implemented): how an agent commit is recognised.

## Live procedure results

Date, command, result, link.

- AC-5, 2026-12-26: pass. Cloud project thread with `gh` signed in, after [#106](https://github.com/sam-bush-projects/ai-bootstrap/pull/106) merged (main at `82e064d`). `pnpm retro:collect --since 2026-12-13` printed 0 human commits and no `human fix` flag for PRs 30, 46, 52 and 56, and 0 red runs for PR 53. Totals: 82 PRs, 0 human commits, 306 CI runs, 11 red runs. A second thread ran it again the same day with the same rows; its totals were 83 PRs and 311 CI runs, still 0 human commits and 11 red runs.
