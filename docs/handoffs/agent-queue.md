---
spec: docs/specs/agent-queue.md
---

# agent-queue: handoff

## Plan

Approved 2026-12-23 by Sam (slice 1 only; a replaced `cancelled` run is ignored, see the spec's Decisions).

- Slice 1 (AC-1, AC-2, AC-3), all in `packages/harness/test/pr-queue.test.ts`, through a stub `gh`:
  - Fixtures `packages/harness/test/fixtures/pr-queue/`: `gh.mjs`, `ready.json`, `README.md`. `ready.json` maps each API path (no query) to its list of pages. The stub serves page 1 unless the query names a page, answers 404 for an unknown path, and logs every call's arguments.
  - AC-1: `--repo o/r`, and the repository from the `origin` remote. Exactly one write: `gh api graphql` with `enablePullRequestAutoMerge`, the PR's `node_id` and `expectedHeadOid` (full SHA).
  - AC-2: closed, draft, fork (also `head.repo: null`), other base, `mergeable: false`, missing approval, no `merge_queue` rule. Approvals: the latest `APPROVED`, `CHANGES_REQUESTED` or `DISMISSED` review of each reviewer counts; `COMMENTED` changes nothing. Two problems print two lines.
  - AC-3: running check, failed check that is not required, pending or failed commit status, missing required check. A bad run on page 2 is found; a required check only on page 2 counts. A `cancelled` run is ignored only when a newer run with the same name and app finished OK; an older `failure` blocks, unless its job was re-run (GitHub then returns only the re-run). No statuses with a combined `pending` state passes.
  - Safety, not labelled AC-4: a `gh` error on a read, or `mergeable: null` on an open PR with no other problem, exits non-zero with no write.
  - `scripts/pr-queue.mjs` and `pr:queue` in `package.json`. One pure function, `notReadyReasons(data)`, holds the rule, apart from the `gh` calls. Reads: `pulls/N`; `rules/branches/<default>`; `pulls/N/reviews` (only when approvals are required); `commits/SHA/check-runs`; `commits/SHA/status`. Lists are read with `per_page=100&page=N` until a page is short, never `--paginate`, which can stop early in cloud sessions.
  - Required approvals: the highest `required_approving_review_count`; 1 more only if that is above 0, `require_extra_approval_for_unattributed_changes` is on and the PR author is a bot. Required checks match by name, and by app when the rule sets `integration_id`; a successful commit status with that context counts too.
  - A closed PR is reported as closed, whatever its `mergeable`. Any error: one `pr-queue:` line on stderr, exit 2, nothing queued. `mergeMethod` is left out: the queue sets it.
  - Docs: `packages/harness/AGENTS.md`. Root `AGENTS.md` waits for slice 2.
- Slices 2 and 3: not planned yet. Run the `planner` for each.

Risks: GraphQL is refused in cloud threads, so nothing can be queued from one before slice 2. Code-owner, last-push and resolved-thread rules are not checked (all off on `main`). Whether "allow auto-merge" must be on is not verified.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | in review   | claude/project-thread-3eh1x0 |     |
| 2   | not started |                              |     |
| 3   | not started |                              |     |

## Next session

Start line: `Build slice 2 of docs/specs/agent-queue.md`, in a new session from latest main. Run the `planner` for slice 2 first.

Read: the spec, this file, `scripts/pr-queue.mjs`.

Lessons:

- `pr-queue.mjs` prints `queued` after any GraphQL answer without `errors`. That the mutation queues a PR without a `mergeMethod` is unproven until AC-7.
- A PR with auto-merge already on gets the mutation again: AC-4 changes that.
- Slice 2 must define how an agent recognises the human's own attached message.
- Root `AGENTS.md` is almost at its size cap: slice 2 trims as many bytes as it adds.
