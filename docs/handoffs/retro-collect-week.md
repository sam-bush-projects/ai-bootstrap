---
spec: docs/specs/retro-collect-week.md
---

# retro-collect-week: handoff

## Plan

Reviewed 2026-12-30 by the main session. Tests are in `packages/harness/test/`, each in a `describe("retro-collect-week")`.

**One rule, one place** (both in `scripts/retro-collect.mjs`): one predicate for "merged in the range" (inclusive UTC dates), called by `fetchData()` and `render()`; `reviewRounds()` for what a reviewer line says. It stays apart from `scripts/pr-verdicts.mjs`, which decides what the check accepts.

**Slice 1** (AC-1 to AC-3, est. 180 core lines):

1. `fixtures/retro/until.json`: two PRs, merged `2026-12-13T23:59:00Z` and `2026-12-14T00:00:00Z`, with different commit and run counts. Reuse `empty-week.json` for the empty range. Add both to the fixtures `README.md`.
2. `retro-collect.test.ts`: AC-1, AC-2. `--until` last and before another flag; `--until` equal to `--since` is accepted.
3. `retro.test.ts`: AC-3. Run the workflow step's real `run` script in a temp folder with `date`, `node` and `gh` stubs (as `runStep()` in `conflict-autofix-docs.test.ts`). The `date` stub fixes the clock and passes the rest to the real `date`. Skill: step 1's command has `--since` and `--until`.
4. `scripts/retro-collect.mjs`: `--until` in `parseArgs()`, one date check for both flags, `until >= since`, the range in `fetchData()` and `render()`. Without `--until` every message stays as it is (learning-loop AC-5).
5. `.github/workflows/retro.yml`: read the clock once, then `SINCE` is `day of week + 6` days before today and `UNTIL` is `day of week` days before (`date +%u`, Monday is 1). Keep `--title "Retro: week of $SINCE"`.
6. Docs: `retro` skill step 1, `docs/retros/README.md`, the "7 days ago" text in `docs/specs/learning-loop.md` Behaviour, `packages/harness/AGENTS.md`, the `AGENTS.md` Commands line (it must not grow the file: 18000-byte cap).

**Slice 2** (AC-4, AC-5, est. 70 core lines):

1. `fixtures/retro/review-rounds.json`, one PR per case in AC-4, plus `not run` on a line with a round number. The inline-code case needs a `-->` later in the body, or today's code already passes it. Use CRLF in one body, and no bullet in one.
2. `retro-collect.test.ts`: AC-4 with `it.each`. The real-comment and no-line cases pass today: they are guards.
3. `reviewRounds()`: remove comments with one alternation that matches an inline code span first (kept) or a comment (removed); anchor the line at its start, after an optional bullet; `not run` gives `0`; else the highest of `round <n>` and `<n> rounds`, or `?`. `template-placeholder.json` still gives `?`.
4. `docs/setup.md`: a pending live-procedure row for AC-5. `docs/specs/README.md`: the index status.

**Answers:**

- `not run` counts only at the start of the verdict, right after `Reviewer (in session):`, as `scripts/pr-verdicts.mjs` reads it. #110, which AC-5 expects to show 0, is written that way. Anywhere on the line would turn `pass, round 2 of 2; e2e not run` into 0.
- `AGENTS.md` Commands shows `--until`, with a shorter comment.
- In learning-loop's Behaviour, slice 1 changes the "7 days ago" sentence and slice 2 the review-rounds line. The rest stays.
- A comment mark in a fenced block, or in inline code over several lines, may still be misread: a rare form, not chased (`docs/testing.md`).
- Both slices change `scripts/**`, so both need /security-review before the push.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-heg8zd | #140 |
| 2   | in review | claude/project-thread-9mq5on |      |

## Next session

Start line: `Record AC-5 of docs/specs/retro-collect-week.md and close the spec`, in a new session from latest main, once slice 2's PR is merged.

Now: branch claude/project-thread-9mq5on, uncommitted none, last `pnpm check` passed, next action once slice 2's PR is merged: mark slice 2 merged, run AC-5 and record it in the spec, set the spec to `implemented` there and in the index, mark the `docs/setup.md` row done, move any lessons out of this file, then delete it.

Read: the spec, this file, the AC-5 row in `docs/setup.md`.

Lessons:

- AC-5 already looks right on real data. On 2026-12-30 slice 1's collector gave 74 PRs for 2026-12-21 to 2026-12-27, without #136. Slice 2's `reviewRounds()` on the same 74 descriptions gave the rounds AC-5 expects, and `?` for the 7 that state no number. The whole command still has to run after the merge.
- `fetchData()` has no offline test, because the tests use `--input`. A run where `gh` is signed in covers it. That week takes a few minutes, so run it in the background.
- The copies get this through template sync, one thread per repository. Portfolio's retro is monthly, so its port needs the last full calendar month.
