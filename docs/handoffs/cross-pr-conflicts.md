---
spec: docs/specs/cross-pr-conflicts.md
---

# cross-pr-conflicts: handoff

## Plan

Approved 2026-12-17 by Sam (slice 1 and slice 2 plans, every question at its default).

Spec: docs/specs/cross-pr-conflicts.md.

- Slice 1 (AC-1, AC-2, AC-3): `scripts/pr-conflicts.mjs` behind `pnpm pr:conflicts`; `open-pr` steps 7 and 11 run it after the main merge and before the push; AGENTS.md Commands and Architecture map. Tests: `test/pr-conflicts.test.ts`, `test/cross-pr-conflicts.test.ts`.
- Slice 2 (AC-4, AC-5, AC-6): `--all --json` (JSON key is the PR number for `origin/pr/<n>`, else the ref name; cells show `#<n>`; stacked pairs skipped; `--all` needs `--json` and takes no `--head`); `.github/workflows/pr-conflicts.yml` (checks out the default branch, `setup-node` from `.nvmrc`, `gh api --paginate` and `jq`, no pnpm or npm, comment step skipped for forks, one `<!-- pr-conflicts -->` comment per PR); `docs/setup.md` AC-6 pending row; AGENTS.md map row, Pull requests bullet, Commands line.
- Slice 3 (AC-7, AC-8): `merge_group` trigger in `ci.yml`, `docs/github/ruleset-merge-queue.json` (left off), its setup row and AGENTS.md Pull requests text; AC-8 only if Sam turns the queue on, else `not run: queue left off`. Run the `planner` for slice 3 only.

Risks: slice 2's own PR runs main's script, which has no `--all` yet, so its first `pr-conflicts` run fails (advisory, not required).

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | merged      | claude/project-thread-j958fa | #49 |
| 2   | in review   | claude/project-thread-8umeig |     |
| 3   | not started |                              |     |

## Next session

Start line: `Build slice 3 of docs/specs/cross-pr-conflicts.md`, in a new session from latest main.

Read: the spec, this file, `.github/workflows/ci.yml`, `docs/github/ruleset-main.json`, `docs/setup.md`.

Lessons:

- Two PRs that both add a row to the AGENTS.md Architecture map conflict on the whole table, because Prettier realigns every row when a longer path joins. Resolve by taking main's table and adding the row back.
- After slice 2 merges, run AC-6 (the live procedure in the spec) and record it in the spec and the `docs/setup.md` row.
- Slice 2 should-fix items left open: a PR that now conflicts with main drops out of `comments`, so an old conflict comment on it is edited to "No conflicts" though it was not checked; refs passed twice (or as both `origin/pr/<n>` and `refs/remotes/origin/pr/<n>`) are not de-duplicated.
