# Specs

Every change starts as a spec. Acceptance criteria become tests. Every harness layer has its own spec too.

## Workflow

1. Copy `_template.md` to `<slug>.md`. The slug is kebab-case and matches the test `describe('<slug>')`.
2. Draft it with `status: draft`. Add a row to the index below.
3. A human approves it. Set `status: approved` and record the decision, dated, under **Decisions**.
4. Write failing `AC-n:` tests. Show that they fail.
5. Implement until the check command passes.
6. After merge, run any live procedures, record the results in the spec, and set `status: implemented`.

**Only implement `approved` specs.**

## Acceptance criteria rules

- Number them `AC-1`, `AC-2`, … **Never renumber.** A dropped criterion is struck through, not deleted.
- Write each as **Given / When / Then** with an observable value (an exit code, an output line, a file).
- Cover failure paths, not only the happy path.
- Name the test file that proves each criterion.
- Tests: `describe('<slug>', …)` containing `it('AC-n: …', …)`, so `grep -rn "AC-n:"` finds the proof.
- **Live procedure:** a criterion only a human or a live system can check (a CI run, a GitHub setting). The spec gives the exact commands and expected output. Until results are recorded, the index shows `approved (AC-n pending after merge)`.

## Slice rules

- Every spec has a `## Slices` table after its criteria: `#`, `ACs`, `What ships`, `Est. core lines`. One slice is one PR.
- Each criterion (not struck through) is in exactly one slice. A slice names only criteria the spec has.
- Slice 1 is the **walking skeleton**: the thinnest path that touches every part the spec needs. Its `What ships` starts with `Walking skeleton:`.
- Budgets are the `AGENTS.md` Limits rows `Core lines per slice` and `Acceptance criteria per slice`. Over budget: split the slice.
- Core lines are additions plus deletions, without lockfiles and `test/fixtures/` files.
- `pnpm slice:size` measures a change's core lines and the specs it touches; `open-pr` stops and asks the human when it exits 1.
- `checkSpecSlices()` in `packages/harness/src/specs.ts` checks these rules in `pnpm check`. Specs written before slices are exempt by name (`LEGACY_UNSLICED`).

## Status values

| Status        | Meaning                                                |
| ------------- | ------------------------------------------------------ |
| `draft`       | Being written. Do not implement.                       |
| `approved`    | A human approved it. Ready to implement.               |
| `implemented` | Merged, every criterion proven, live results recorded. |
| `superseded`  | Replaced. Link the replacement at the top.             |

## Index

| Spec                                                | Phase   | Packages                  | Status                                                                       |
| --------------------------------------------------- | ------- | ------------------------- | ---------------------------------------------------------------------------- |
| [harness-foundation](harness-foundation.md)         | harness | root                      | implemented                                                                  |
| [fast-feedback](fast-feedback.md)                   | harness | root, harness             | implemented                                                                  |
| [test-pyramid](test-pyramid.md)                     | harness | root, test-utils, harness | implemented                                                                  |
| [subagents](subagents.md)                           | harness | root, harness             | implemented                                                                  |
| [skills](skills.md)                                 | harness | root, harness             | implemented                                                                  |
| [hooks](hooks.md)                                   | harness | root, harness             | implemented                                                                  |
| [mcp](mcp.md)                                       | harness | root, harness             | implemented                                                                  |
| [pr-loop](pr-loop.md)                               | harness | root, harness             | approved (AC-8 case 4 pending after merge)                                   |
| [guardrails](guardrails.md)                         | harness | root, harness             | approved (AC-9 step 8, AC-14 pending after merge; AC-14 passed before merge) |
| [learning-loop](learning-loop.md)                   | harness | root, harness             | implemented                                                                  |
| [setup-check](setup-check.md)                       | harness | root, harness             | implemented                                                                  |
| [vertical-slices](vertical-slices.md)               | harness | root, harness             | implemented (AC-12 failed: slice 1 over budget)                              |
| [pre-push-review](pre-push-review.md)               | harness | root, harness             | implemented                                                                  |
| [agent-commits](agent-commits.md)                   | harness | root, harness             | implemented                                                                  |
| [agent-setup](agent-setup.md)                       | harness | root, harness             | implemented                                                                  |
| [merge-main-before-push](merge-main-before-push.md) | harness | root, harness             | approved (AC-5 pending after merge)                                          |
| [slice-sizing](slice-sizing.md)                     | harness | root, harness             | approved                                                                     |
| [template-sync](template-sync.md)                   | harness | root, harness             | draft                                                                        |
