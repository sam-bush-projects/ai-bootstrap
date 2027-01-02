---
spec: docs/specs/usage-warning.md
---

# usage-warning: handoff

## Plan

Reviewed 2027-01-02 by the main session.

Tests go in a new `describe("usage-warning")` in each named file, under `packages/harness/test/`.

| AC               | Tier | File                           |
| ---------------- | ---- | ------------------------------ |
| AC-1             | unit | `usage-watch.test.ts`          |
| AC-2, AC-3, AC-4 | e2e  | `hooks-stop-check.e2e.test.ts` |
| AC-5             | live | recorded in the spec when run  |
| AC-6             | e2e  | `hooks-stop-check.e2e.test.ts` |
| AC-7             | e2e  | `check.e2e.test.ts`            |

**Slice 1**

1. Red, `usage-watch.test.ts`: hoist `project()` and its helpers. AC-1 asserts the full text, with the new sentence between `end the session.` and `Commit and push only`. Update the exact text in the usage-handoff AC-2 test; keep it exact.
2. Red, `hooks-stop-check.e2e.test.ts`: hoist `cleanRepo()` and `stop()`. Set `CLAUDE_PROJECT_DIR` to the copy, or a test can reach the real checkout's record. Warn a session by running the real `usage-watch` on a written `.claude/usage.json`; hand-write `usage-warned.json` only for the corrupt and reset cases. The existing AC-11 tests keep their assertions. The missing, corrupt and reset cases pass already: they guard today's behaviour.
3. Green, `.claude/hooks/lib/usage.mjs`, the domain module: `readWarned(now)` (moved from `usage-watch.mjs`), `claimHandoffStop(sessionId, now)` and `namesLimit(reply)`. The claim marks every live warned window as used, as a second key per window in `usage-warned.json` (`five_hour_handoff`), so expiry needs no new code. If the mark can't be written, it returns false.
4. Green, `usage-watch.mjs`: the new sentence. `stop-check.mjs`: `stop_hook_active` returns first and claims nothing; then claim, before the check runs; then git status; then the check on a dirty tree. A stop that is not a handoff stop keeps today's path and text.
5. Docs: `.claude/rules/hooks.md`, a dated line in `docs/specs/usage-handoff.md` and `docs/specs/hooks.md`, `packages/harness/AGENTS.md`, the AC-5 row in `docs/setup.md`, the spec index.

**Slice 2**

1. `hooks-stop-check.e2e.test.ts`: move the no-pnpm test into `describe("usage-warning")` as AC-6, with every assertion kept.
2. `check.e2e.test.ts`: move the second run of the fast-feedback AC-4 test into AC-7, with `pnpm --silent check`. In the AC-4 run, assert that `$ node scripts/check.mjs` is there: without that control, AC-7 could pass for the wrong reason. Neither test can fail first; show AC-7 failing once with `-s`.
3. Docs: the link in `docs/specs/hooks.md` to AC-6 and to the 2027-01-01 decision in `docs/specs/fast-feedback.md`; that decision line, which still says `pnpm -s check`.

**Answers to the plan's questions**

- A check or `git status` that could not run on a handoff stop counts as "not run": a reply that names the limit gets today's warning, and one that doesn't is blocked once, with the reason it could not run.
- An empty last reply counts as a missing one.
- Two windows warned together give one handoff stop.

## Slices

| #   | State     | Branch                       | PR  |
| --- | --------- | ---------------------------- | --- |
| 1   | merged    | claude/project-thread-44zvzi | 170 |
| 2   | in review | claude/project-thread-arpo7y |     |

## Next session

Start line: `Record AC-5 of docs/specs/usage-warning.md`, in a new session from latest main, once the maintainer has run the live check.

Now: branch claude/project-thread-arpo7y (slice 2), uncommitted none, last `pnpm check` passed, next action close the spec once slice 2 has merged and AC-5 is recorded: mark slice 2 merged, set the spec to `implemented`, move the lessons below and delete this file.

Read: AC-5 in the spec, and its row in `docs/setup.md`.

Lessons:

- `pnpm check` skips the e2e tests. Run `hooks-stop-check` with `vitest.e2e.config.ts` too; it takes about 4 minutes.
- `pnpm slice:size` exits 1 on both slices: they touch older specs (`hooks.md`, `usage-handoff.md`, `fast-feedback.md`), as the approved Slices table asks.
- The copies get each slice through template sync. chin-up's own `docs/handoffs/usage-warning.md` goes away with its port.
