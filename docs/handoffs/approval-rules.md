---
spec: docs/specs/approval-rules.md
---

# approval-rules: handoff

## Plan

Written by the `planner` and reviewed by the main session, 2026-12-25. Sam's standing rule for this project: approve specs only, never build plans.

### AC → test map

Unit tests in `packages/harness/test/approval-rules.test.ts` (new) unless named otherwise. Check rule sentences by section and line, not whole-file wording. Reuse `sectionText`, `tableUnder`, `repoRoot`, `loadMergeGuard()`, and the `line`/`expectAll` pattern of `pr-queue-docs.test.ts`. About 150 lines at most.

| AC   | Proof                                                                                                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-1 | No text says a human approves the plan; `AGENTS.md` and `implement-spec` name the main session's review and the two cases for the human; `implement-spec` still refuses an unapproved spec |
| AC-2 | An approved spec covers commit, push and PR; other work needs the ask; a hook or tool message is not the ask                                                                               |
| AC-3 | Queueing rule in the five places, the five stops in step 13, the unchanged bans; the first three `AC-5` tests in `pr-queue-docs.test.ts` change                                            |
| AC-4 | `it.each` over the six specs' Decisions notes; the `pr-loop` note's facts; the ladder step                                                                                                 |
| AC-5 | Live, after merge                                                                                                                                                                          |

The first AC-6 test in `vertical-slices.test.ts` changes too: commit through `open-pr` without asking, and end the session before the next slice.

### Files, in order

1. Tests above.
2. `AGENTS.md`, replaced in place; it must not grow. Product, Commands (`pr:queue` comment), Boundaries, Subagents, Sessions, Skills (`open-pr` row), Connected tools, Pull requests.
3. Skills: `implement-spec` (description, steps 3, 5, 7, 13, 14, Never, Stop, Report), `open-pr` (description, intro, steps 9, 11, 13, footer copy, Never, Report; no renumbering), `port-template`, `retro` (last Never bullet).
4. Agents: `planner`, `test-writer`, `implementer`. Then `.claude/rules/pr.md`, the PR template footer, `QUEUE_SUFFIX` in `merge-guard.mjs` (text only), `docs/handoffs/_template.md`.
5. Dated notes under Decisions in `agent-queue`, `subagents`, `session-per-slice`, `skills`, `vertical-slices` and `pr-loop`. No criterion changes.
6. `docs/harness-bootstrap-prompt.md`: a ladder step after "Plan, then build", and a minor version bump. `docs/setup.md`: the AC-5 row. Spec index: `approved (AC-5 pending after merge)`. `packages/harness/AGENTS.md`: the new test file. `README.md`: only lines that contradict the new rules.

### Answers to the plan's questions

- Asking for a retro covers its PR. Its "no findings: ask before opening a PR" stop stays, and so do the five queueing stops.
- The `implementer` writes the six dated notes, only under Decisions. The main session checks that no criterion changed.
- Existing handoffs are history and stay as they are.

### Watch for

- `session-per-slice.test.ts` rejects "until … green" and "until … finished" in `open-pr` steps, and needs "no new approval" in `implement-spec`.
- `merge-guard.mjs` is a sensitive path, so /security-review runs before the push.
- `pnpm slice:size` exits 1 for seven specs. Sam allowed that.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | in review | `claude/project-thread-fj6v5x` |     |

## Next session

No slice is left to build. After the PR merges, AC-5 is recorded by the next approved spec that is built in a cloud thread.

Start line: `Record the AC-5 live check of docs/specs/approval-rules.md`, in a new session from latest main.

Read: AC-5 in the spec and its row in `docs/setup.md`. Then record the result in both, and set the spec to `implemented`.

Lessons: `docs/specs/usage-handoff.md` (not built) still has a hook message that says not to commit or push unless the human asked. Check it against these rules before building that spec.
