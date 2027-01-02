---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2026-12-25
---

# refactor-step: clean up the code once the tests pass, before the review

## Problem

The build order has red (`test-writer`) and green (`implementer`), but no refactor step. The `implementer` is told to make "the smallest correct change" and stops when `pnpm check` passes. The `reviewer` is read-only and checks the change against the spec, so repeated code, needless complexity and wasted work reach the pull request. The maintainer wants one step whose only job is to make the finished code cleaner and more efficient while the tests keep passing.

## Scope

**In:**

- A fifth build agent, `refactorer`, run by `implement-spec` once per slice, after the `implementer` and before the `reviewer`.
- A check that the refactor changed no test, fixture or spec, and a way to undo it.
- Its rows in `docs/models.md` and the `AGENTS.md` Limits table.
- A `Refactor:` line in the PR body, so a retro can judge whether the step pays off.

**Out:** (each item says where it goes instead)

- Finding bugs → the `reviewer`.
- Finding security problems → the security review step, which has its own spec.
- Cleaning up code the slice did not change → its own spec and PR. The `refactorer` reports it as a follow-up.
- Refactoring tests → not planned. The tests are the proof that behaviour did not change, so they stay fixed during the step.
- A lint rule for complexity or duplication → not planned here.
- Porting to job-alerts and Portfolio → `template-sync`, one thread per repo, after each slice merges.

## Behaviour

### Order

`planner` → (human approves the plan) → `test-writer` → `implementer` → **`refactorer`** → `reviewer`.

The review comes last, so it covers the final code, and the tree it records is the one that is pushed.

### The `refactorer`

- **Gets:** the spec path, the slice and the base ref. It does not get the plan or the `implementer`'s report, so it reads the code fresh.
- **Starts** only when `pnpm check` passes. If it does not, it changes nothing and reports that.
- **Looks for** four things in the slice's diff:
  - reuse: new code that repeats a helper the repo already has;
  - simplification: dead code, copy-paste, deep nesting, state that can be derived;
  - efficiency: repeated work or repeated reads, slow work on a path that runs often;
  - level: a special case where a small change to the underlying code is simpler.
- **Changes** only source files that are already in the slice's diff. An improvement that needs another file is reported as a follow-up.
- **Keeps behaviour the same:** outputs, error messages, exit codes, exported names and the order of side effects.
- **Works in small steps:** one change, then the affected package's tests. A change that turns a test red is undone, not patched. It ends with `pnpm check`.
- **Never** edits tests, fixtures, specs or acceptance criteria, adds a dependency, or commits.
- **May change nothing.** "Nothing to change" is a good result. A change needs a named cost that it removes, not a matter of taste.
- **Reports** each change with the cost it removes, what it skipped and why, follow-ups, and the last line of `pnpm check`.

### In `implement-spec`

- The step runs once per slice. It is not run again after review fixes, so the review rounds stay at 2.
- It is skipped when the slice changes no source file (docs or configuration text only). The session says so.
- The main session runs `pnpm refactor:check --start` before the agent, and `pnpm refactor:check <tree>` after it.
- If the agent hits `maxTurns`, or the check fails, the main session undoes the refactor and goes on to the review with the `implementer`'s code. A failed refactor never blocks a slice.

### `pnpm refactor:check`

`scripts/refactor-check.mjs`, Node built-ins only:

- `--start` prints the hash of the working tree, untracked files included. It uses `snapshotTree()` from `.claude/hooks/review-record.mjs`, which leaves the index and the files alone.
- `<tree>` compares that snapshot with the working tree now:
  - no protected file changed: prints `refactor-check: <n> files changed, +<a> -<d>` and exits 0;
  - a test file, a file under `test/` or `docs/specs/`, or a dependency manifest changed: prints `refactor-check: protected file changed: <path>` for each and exits 1;
  - a bad or missing hash, or a git error: prints `refactor-check: <message>` and exits 2.
- `--undo <tree>` puts the working tree back to that snapshot: changed and deleted files are restored, and files added since are removed. It prints `refactor-check: restored <n> files`.

### PR body

One line under Commands run: `Refactor: <n> changes`, `Refactor: nothing to change`, `Refactor: undone (<reason>)` or `Refactor: skipped (no source changed)`.

## Acceptance criteria

- **AC-1:** Given `.claude/agents/`, when `checkAgents()` and `checkModels()` run, then both return no errors with `refactorer.md` present, with the tools Read, Grep, Glob, Edit, Write and Bash, `maxTurns: 30` equal to its Limits row, and a row in `docs/models.md`; without `refactorer.md`, `checkAgents()` returns `refactorer.md: missing from <dir>`. — `packages/harness/test/refactor-step.test.ts`
- **AC-2:** Given `refactorer.md`, then its Inputs name the spec path, the slice and the base ref and say it gets no plan; its Steps name reuse, simplification, efficiency and level, start from a passing `pnpm check`, and undo a change that turns a test red; and its Never section forbids editing tests, fixtures, specs and acceptance criteria, changing behaviour, adding a dependency and touching files outside the slice's diff. — same file
- **AC-3:** Given `implement-spec` and the `AGENTS.md` Subagents section, then both name the five agents in the order in Behaviour; `implement-spec` runs the `refactorer` once per slice, skips it when no source changed, and goes on to the review when the refactor fails. — same file
- **AC-4:** Given a temp repo with uncommitted and untracked files, when `--start` runs, then it prints a tree hash and `git status` is unchanged; after a source edit, `<tree>` prints `refactor-check: 1 files changed, +<a> -<d>` and exits 0. — `packages/harness/test/refactor-check.test.ts`
- **AC-5:** Given the same repo, when a test file, a fixture, a spec or a `package.json` is changed, added or deleted after `--start`, then `<tree>` prints a `protected file changed` line for each and exits 1; with an unknown hash, or outside a git repo, it exits 2. — same file
- **AC-6:** Given a source file changed, one deleted and one added after `--start`, when `--undo <tree>` runs, then the working tree's hash equals `<tree>` again, and work that was uncommitted before `--start` is still there. — same file
- **AC-7:** Given `implement-spec`, `open-pr` and the PR template, then `implement-spec` runs `pnpm refactor:check` before and after the `refactorer` and `--undo` when it fails, and the other two have the `Refactor:` line under Commands run. — `packages/harness/test/refactor-step.test.ts`
- **AC-8 (live procedure):** Given slice 1 is merged, when the next slice is built with `/implement-spec`, then the `refactorer` runs between the `implementer` and the `reviewer`, `pnpm check` passes after it, and the review covers the refactored code. A human or the session records the changes it made here. — results recorded below after merge.

## Slices

| #   | ACs                    | What ships                                                                                                            | Est. core lines |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-8 | Walking skeleton: the `refactorer` agent, its place in `implement-spec` and `AGENTS.md`, its model and Limits rows.   | 260             |
| 2   | AC-4, AC-5, AC-6, AC-7 | `pnpm refactor:check` proves that tests stayed the same and undoes a failed refactor; the `Refactor:` line in the PR. | 330             |

Slice 1 works without slice 2: the agent undoes its own red changes, and the main session reads the diff, as it does for the `implementer`.

Slice 1 also changes the places that say there are four agents: `AGENT_RULES`, the `subagents` AC-1 test, `LIMIT_PATTERNS` in `guardrails.test.ts`, `docs/harness-plan.md` and `docs/harness-bootstrap-prompt.md`. It adds a dated note to `docs/specs/subagents.md`.

## Open questions

- **What form the step takes.** → default: A.

  | Option                                                        | Basis              | Evidence                                                                                                                                                                                                                                     | Source                                                        |
  | ------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
  | **A. A `refactorer` agent in `implement-spec` (recommended)** | practice, judgment | Refactoring is the third step of test-driven development, and skipping it is the most common way to get it wrong. A separate agent reads the code fresh, runs every time and can be held to this repo's rules, such as never touching tests. | https://www.martinfowler.com/bliki/TestDrivenDevelopment.html |
  | B. Run Claude Code's built-in `/simplify` as the step         | practice           | Nothing to maintain, and it looks for the same four things. But it starts four agents each time, its text does not protect tests, and it can change with any Claude Code release. A person can still run it by hand.                         | https://code.claude.com/docs/en/commands                      |
  | C. Tell the `implementer` to refactor before it finishes      | judgment           | Cheapest. But the agent that wrote the code judges its own work, which `subagents` was written to avoid.                                                                                                                                     |                                                               |

- **Model for the `refactorer`.** → default: A.

  | Option                              | Basis    | Evidence                                                                                                                                                                                                   | Source           |
  | ----------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
  | **A. Sonnet, medium (recommended)** | judgment | The files are fixed, the tests catch most broken behaviour, and the Opus `reviewer` reads the result. It is judgment: nothing here measures it yet. The `Refactor:` line will show if it finds too little. |                  |
  | B. Opus, medium                     | judgment | Better at seeing the right design, which no test can check. Adds a second Opus agent run to every slice after the plan.                                                                                    | `docs/models.md` |

- **When it runs.** → default: A.

  | Option                                               | Basis    | Evidence                                                                       | Source |
  | ---------------------------------------------------- | -------- | ------------------------------------------------------------------------------ | ------ |
  | **A. Every slice that changes source (recommended)** | judgment | No one has to remember it, and an agent that finds nothing ends early.         |        |
  | B. Only above a size, for example 100 core lines     | judgment | Saves runs on small slices, but adds a limit to tune before there is any data. |        |
  | C. Only when the human asks                          | judgment | Cheapest, but it will be forgotten.                                            |        |

## Decisions

Product-owner decisions, dated.

- 2026-12-25: Sam approved the spec with the `refactorer` agent on Sonnet, medium. The other open questions keep their defaults.
- 2026-12-26: Bug fix, no criterion changed. The `refactorer` and the `reviewer` read uncommitted work with `git diff --merge-base <base>`, because `git diff <base>` also showed changes that only main had. `pnpm refactor:check` never reads the base, so it was not affected. Found by the Portfolio port.
- 2027-01-02 (`light-route`): a slice marked `light` has no `refactorer` run. The main session uses `pnpm refactor:check` to show that its tests didn't change while it wrote the code. See `docs/specs/light-route.md`.

## Dependencies

- subagents, skills, model-selection slice 1, pre-push-review (all merged).
- Changes the same files as `grill-me` (PR #90: `AGENTS.md`) and the security review spec (`open-pr`). Whichever merges second merges main.
- `AGENTS.md` is 17,303 bytes of 18,000 on main, so slice 1 adds at most about 300 bytes.

## Live procedure results

- **AC-8, 2026-12-25: passed**, in a cloud thread on main at `926cd04`, building slice 2 with the `implement-spec` steps (slice 1 merged as PR 93).
  - **Order:** `test-writer`, `implementer`, `refactorer`, then `reviewer` on the refactored code. The `reviewer`'s first round, on commit `46c6c327`, had no blocking findings.
  - **Changes it made:** one, in `scripts/refactor-check.mjs`: it removed a duplicate check from `--undo`, because the error message already removes duplicates.
  - **Checks after it:** `pnpm refactor:check <tree>` printed `refactor-check: 1 files changed, +1 -1` and exited 0, `git status --short -uall` was unchanged, and `pnpm check` passed.
  - **Follow-ups it reported:** the script passed `GIT_*` variables on to git, while `snapshotTree()` drops them. The session fixed that before the review. Four scripts now have their own `git()` helper; not changed here.
  - **Second run, PR 94 (reported by its thread):** the `refactorer` ran after the `implementer` and found nothing to change, `pnpm check` passed, and two `reviewer` rounds followed.
