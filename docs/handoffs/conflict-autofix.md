---
spec: docs/specs/conflict-autofix.md
---

# conflict-autofix: handoff

## Plan

Approved 2026-12-22 by Sam (slice 1 only, with the spec amendment dated the same day, split into two PRs).

- PR 1 of slice 1: the spec amendment, and `scripts/merge-tree.mjs`. It exports `mergeTools(fail)`, which returns `{ git, requireMergeTree, conflictPaths }`, moved unchanged from `scripts/pr-conflicts.mjs`. Each script passes its own `fail`, so its prefix and exit 2 stay its own. Proof: `pr-conflicts.test.ts`, unedited.
- PR 2 of slice 1 (AC-1 to AC-5):
  - Tests: `packages/harness/test/conflict-autofix.test.ts` (AC-1, AC-2: temp SHA-256 repo), `packages/harness/test/conflict-autofix-docs.test.ts` (AC-3, AC-4: parsed YAML and docs), and three added `LIMIT_PATTERNS` entries in `guardrails.test.ts`, one for each new Limits row. AC-5 is a live procedure after merge.
  - `scripts/conflict-autofix.mjs` on top of `mergeTools`; `conflict:autofix` in `package.json`.
  - `.github/workflows/conflict-autofix.yml`: jobs `find` and `fix`. `fix` is skipped when the list is empty, sets `fail-fast: false`, and checks out with `persist-credentials: false`. The Claude step has `continue-on-error: true`. The last step labels only a PR that really conflicted, and checks the `origin/main` commit that this run merged. Branch, file names and the `pr` input reach shell steps only through `env`.
  - `AGENTS.md`, `docs/setup.md`, `open-pr` step 11 (label removal after the push), `packages/harness/AGENTS.md`, the spec index.
- Slice 2 (AC-6, AC-7): not planned yet. Run the `planner` for slice 2.

Risks: the Claude GitHub App may be refused a push that carries workflow changes (the PR then gets the label); a delete/modify conflict may end up labelled, because `git rm` isn't allowed; the app's push starting CI is unproven until AC-5.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | in review   | claude/project-thread-awc0g8 | #67 |
| 2   | not started |                              |     |

## Next session

Start line: `Build slice 2 of docs/specs/conflict-autofix.md`, in a new session from latest main. Run the `planner` for slice 2 first.

Read: the spec, this file, `packages/harness/src/specs.ts` (`checkSpecIndex()`), `docs/specs/README.md`. AC-5 is separate: it waits for the `docs/setup.md` rows.

Lessons:

- `claude-code-action` runs with `--permission-mode auto` unless `claude_args` sets a mode. `default` is what makes `--allowedTools` a limit.
- A workflow-level concurrency group is taken even when every job is skipped, so skipped runs need a group of their own.
- `claude-code-action` accepts only `workflow_dispatch`, `repository_dispatch`, `schedule` and `workflow_run` as automation events. Check an action's docs for the event before a spec fixes its trigger.
- `cross-pr-conflicts.test.ts` checks that the first `gh api` in `open-pr` step 11 follows the merge, so the label removal goes after the push.
- Limits row names must not contain "CI reviewer" or "CI fix rounds": existing tests find rows by those words.
