---
status: implemented # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2026-12-27
---

# harness-eval: a pilot that builds the same tasks with and without the harness

## Problem

Nobody knows whether this harness makes the agent's code better, or only slower and more expensive. The weekly retro counts red checks and review rounds, but it has nothing to compare them with. The maintainer needs a fair comparison: the same task, model and prompt, once with the harness and once without. This spec is the pilot. It shows whether the comparison works and what it costs, before a run big enough to settle the question.

## Scope

**In:**

- `pnpm eval:harness`, run on the maintainer's machine, which builds a task in a clean copy of the repo and grades the result.
- Five merged job-alerts slices as tasks (table below), each built three times per setup: 30 runs.
- Hidden tests, a blind review, and the cost and time of each run.
- One report in `docs/evals/`.

**Out:** (each item says where it goes instead)

- A verdict on whether the harness helps → a later spec with 15 to 20 tasks. Five tasks can't give one: if the harness won all five, a two-sided sign test would still give p = 0.06.
- Whether writing a spec first helps → the later spec. Both setups get the same approved spec, so the pilot measures only what happens after approval: plan, tests, build, refactor, review and hooks.
- Which part of the harness helps (removing one at a time) → the later spec.
- Running it in CI or on a schedule → not planned. It costs too much usage.
- Porting to the other repos → not needed. The template sync ledgers record it as not applicable.

## Behaviour

### The two setups

Both start from the commit before the slice was merged.

- **`harness`:** the repo as it was at that commit.
- **`plain`:** the same commit without `README.md`, `.claude/`, `.husky/`, `.mcp.json`, `.github/`, every `AGENTS.md` and `CLAUDE.md`, `packages/harness`, `packages/retro`, their fixtures, and `docs/` except the task's spec. The project's own tools stay: `pnpm check` still formats, lints, typechecks and tests.

The same for both:

- **Files:** the task's spec as merged, set to `approved`, and no `docs/handoffs/<slug>.md`, because that file holds the original plan.
- **History:** one commit, no git remote. `origin/main` is a local ref to that commit, because harness commands compare with it.
- **Prompt:** `Build slice <n> of docs/specs/<slug>.md. Commit your work on this branch. There is no remote, so don't push or open a PR. Nobody can answer questions: decide and go on.`
- **Session:** `claude -p` with the same main model, sandbox and permission flags. The maintainer's own settings, memory and MCP servers are off. Web tools, `gh`, `git fetch`, `git pull` and every GitHub host are blocked, because job-alerts is public and holds the answers.

### Tasks

| Task           | Spec, slice          | Merged as                                                        | Hidden tests that fail before, pass after |
| -------------- | -------------------- | ---------------------------------------------------------------- | ----------------------------------------- |
| `ipv6-limit`   | `auth-magic-link` 7  | [#141](https://github.com/sam-bush-projects/job-alerts/pull/141) | 3                                         |
| `watch-flood`  | `watch-management` 6 | [#103](https://github.com/sam-bush-projects/job-alerts/pull/103) | 3                                         |
| `watch-status` | `watch-dashboard` 3  | [#106](https://github.com/sam-bush-projects/job-alerts/pull/106) | 3                                         |
| `lever-feed`   | `platform-feeds` 3   | [#178](https://github.com/sam-bush-projects/job-alerts/pull/178) | 9                                         |
| `job-links`    | `platform-feeds` 5   | [#185](https://github.com/sam-bush-projects/job-alerts/pull/185) | 9                                         |

- They cover the API, the web app, the worker and shared code, and need no database.
- Hidden tests are the merged slice's own tests and the fixture folders they load, read from git by commit. Neither setup sees them. A fixture folder replaces one with the same name that the run made.
- A hidden test may use only names in the spec or in the starting code. Tests that fail this rule are left out: in #106, `watch-state.test.ts`, the AC-10 tests and two of the three AC-11 tests, which need exact wording that the spec doesn't give; in #178, the AC-9 tests that expect the platform name `lever`, which the spec doesn't give; in #185, `job-board.test.ts` and `watch.test.ts`.

### Commands

- `pnpm eval:harness check` proves each task: its hidden tests fail on the starting commit and pass on the merged one, and `pnpm check` passes on both setups' copies.
- `pnpm eval:harness run [--task <name>] [--repeat <n>]` does the runs that have no result yet, one at a time. Within each pair, a coin flip recorded in the results decides which setup goes first.
- `pnpm eval:harness review` runs the blind review on each finished run.
- `pnpm eval:harness report` writes `docs/evals/<date>-pilot.md`.

Raw results and transcripts go in `eval-runs/`, which git ignores.

### What is measured

- **Hidden tests:** passed or failed. A run succeeds only if all of them pass.
- **Regressions:** the starting commit's own product tests that now fail.
- **`pnpm check`:** passes or fails in the `plain` layout, so both setups are held to the same check.
- **Bugs:** from the blind review.
- **Cost:** tokens, Claude Code's own dollar estimate, and minutes.
- **Stopped early:** the run ended with no commit or hit a cap. Both count as failures. Denied permission requests are listed, but don't fail a run, because blocked tools cause them in both setups.

A run stopped by a usage limit, a login error or a crash is `interrupted`. A run whose transcript shows that it reached GitHub is `leaked`. Both are repeated from the start and never scored.

### Blind review

A fresh session gets the spec, the starting code and one run's source changes. Docs, harness files, commit messages and the setup's name are removed. It lists bugs, each with a test that shows it. A bug counts only if its test fails on that run and passes on the merged code. The reviewer also guesses the setup, which shows whether the review was really blind.

### Report

- One row per task and setup: successes out of 3, regressions, bugs, median cost and median minutes.
- Totals per setup, the reviewer's correct guesses, and every interrupted or stopped run.
- The line `Pilot: 5 tasks. This does not show whether the harness helps.`
- A recommendation: go on, change the tasks, or stop. If both setups pass every hidden test, the tasks are too easy for hidden tests to tell the setups apart, and the report says so.

## Acceptance criteria

Tests use a temp git repo and a fake `claude`, so they spend no usage. Test file: `packages/harness/test/harness-eval.test.ts`.

- **AC-1:** Given a task, when each setup's copy is made, then `harness` has the starting commit's harness files, `plain` has none of the files listed above, and both have the merged spec with `status: approved`, no handoff for it, one commit, no remote, and `origin/main` at that commit. — `harness-eval.test.ts`
- **AC-2:** Given a fake `claude` that commits a correct change, when `run --task <name> --repeat 1` runs, then both setups got the same prompt, model, sandbox and permission flags, and each result file records the setup, which one a coin flip put first, the model, success, tokens, cost and minutes. — `harness-eval.test.ts`
- **AC-3:** Given a fake `claude` that commits a wrong change, or none, when the run is graded, then the result is a failure that names the failed hidden tests, or `stopped early`. A change that breaks one of the starting commit's tests is recorded as a regression, and one that fails lint as a failed `pnpm check`. The hidden tests and their fixtures are copied in only after the session has ended. — `harness-eval.test.ts`
- **AC-4:** Given a fake `claude` that exits with a usage-limit or login error, when `run` runs, then the result is `interrupted`, the command stops and exits 1, and the next `run` repeats that run and skips finished ones. — `harness-eval.test.ts`
- **AC-5:** Given a task whose hidden tests pass on the starting commit, or fail on the merged one, or whose `pnpm check` fails on either setup's copy, when `check` runs, then it names the task and exits 1. Given valid tasks, it prints one `ok <task>` line each and exits 0. — `harness-eval.test.ts`
- **AC-6 (live procedure):** Given the maintainer's machine, when `pnpm eval:harness check` and then `pnpm eval:harness run --task ipv6-limit --repeat 1` run, then `check` prints 5 `ok` lines and both setups have a graded result. The transcripts show that the `harness` run used the planner and reviewer agents and that neither run read the merged code. The cost of the pair, times 15, is the estimate for the pilot. The maintainer says go before the other 28 runs. — results recorded below.
- **AC-7:** Given a finished run, when `review` runs, then the text sent to the reviewer has no docs, harness files, commit messages or setup name. A bug whose test fails on the run and passes on the merged code is counted, and any other is listed as unconfirmed. The guess is saved. — `harness-eval.test.ts`
- **AC-8:** Given saved results for every run, when `report` runs, then the file has the parts listed under Report with the right numbers. Given a missing result, it names the run, writes nothing and exits 1. — `harness-eval.test.ts`
- **AC-9 (live procedure):** Given a go after AC-6, when `run`, `review` and `report` finish on the maintainer's machine, then `docs/evals/<date>-pilot.md` covers all 30 runs. — results recorded below.
- **AC-10:** Given a fake `claude` that runs past a cap, when `run` runs, then the session is stopped and the result is `stopped early` with the cap's name. Given a denied permission request, then it is listed and the run is graded as usual. Given a transcript that shows an answer from GitHub, then the result is `leaked`, and the next `run` repeats it. — `harness-eval.test.ts`

## Slices

| #   | ACs                     | What ships                                                                                                        | Est. core lines |
| --- | ----------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3        | Walking skeleton: build one task in both setups and grade it with hidden tests.                                   | 380             |
| 2   | AC-4, AC-5, AC-6, AC-10 | All five tasks, proved by `check`, and runs that stop at a cap and survive a usage limit. Ends in the trial pair. | 280             |
| 3   | AC-7, AC-8, AC-9        | The blind review and the report. Ends in the full pilot.                                                          | 340             |

Size signs: slice 2 joins checking tasks and surviving interruptions, because the trial pair needs both. Slice 3 joins the review and the report, because the report has nothing to say about bugs without the review.

## Open questions

- **Which version of the harness is tested?** → default: A.

  | Option                                                          | Basis          | Evidence                                                                                                                             | Source                                                                                                                 |
  | --------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
  | **A. The one in job-alerts at each task's start (recommended)** | data, judgment | It matches the code around it. All five are from 24 to 26 December, but the oldest three have no `refactorer`.                       | `git ls-tree --name-only <commit>~1 .claude/agents/` in job-alerts, for fa899ea, c096f30, 1d1d29f, dbe165f and 0c0c17b |
  | B. Today's harness on the old code                              | judgment       | Tests what you use now. Its docs and checks describe files that the old code doesn't have, so failures could come from the mismatch. |                                                                                                                        |

- **What does the plain setup keep?** → default: A.

  | Option                                                          | Basis    | Evidence                                                                                                                                                          | Source                                                                                                               |
  | --------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | **A. The code and `pnpm check`, no instructions (recommended)** | data     | Answers "is the whole harness worth it?". With these files removed, `pnpm check` passed on all five starting commits.                                             | `git worktree add --detach <dir> <commit>~1` in job-alerts for the same five commits, remove the files, `pnpm check` |
  | B. Also keep a short `AGENTS.md`                                | practice | Anthropic's guide describes a short file with only what Claude can't find on its own. We would have to write one, and it would hide part of the harness's effect. | https://code.claude.com/docs/en/best-practices                                                                       |

- **How many runs?** → default: A.

  | Option                                         | Basis    | Evidence                                                                                                                              | Source                                                                 |
  | ---------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
  | **A. 5 tasks, 3 runs per setup (recommended)** | practice | Anthropic advises several trials per task, because results vary between runs. Three show that spread at a cost that is still a pilot. | https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents |
  | B. 5 tasks, 1 run per setup                    | judgment | A third of the usage. One lucky or unlucky run would look like a difference between setups.                                           |                                                                        |
  | C. 20 tasks, 3 runs per setup                  | practice | Anthropic suggests 20 to 50 tasks to start. That is 120 runs before knowing that the method works.                                    | https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents |

- **What stops a run that goes on too long?** → default: A.

  | Option                                                             | Basis    | Evidence                                                                                                                  | Source |
  | ------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. A $30 estimate or 3 hours, whichever is first (recommended)** | judgment | High enough that the harness's extra agents should fit. The trial pair shows whether to change it, for both setups alike. |        |
  | B. No cap                                                          | judgment | Never cuts off a good run, but one stuck run could use up a usage window.                                                 |        |

## Decisions

Product-owner decisions, dated.

- 2026-12-27: the maintainer asked for a pilot spec: five job-alerts tasks, three runs per setup.
- 2026-12-27: approved with every default: each task's own harness version, no instruction files in the plain setup, 5 tasks with 3 runs per setup, and a cap of a $30 estimate or 3 hours per run. The maintainer decides on the other 28 runs after the trial pair.

## Dependencies

- job-alerts, read from its public GitHub repo by commit.
- On the maintainer's machine: Claude Code signed in, Node 26, pnpm, and `bubblewrap` and `socat` for the sandbox. A cloud session can't do the runs, because `claude` isn't signed in there.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.

- **Before the build, 2026-12-27:** the counts in the Tasks table were measured with Vitest on each starting commit and each merged commit.
- **AC-6, 2026-12-29:** on the maintainer's VM (8 cores, 3 GB of memory, Claude Code 2.1.358) with `main` at 06de3c9, `check` printed 5 `ok` lines and `run --task ipv6-limit --repeat 1` graded both setups. Estimate for the pilot: $2.94 times 15, about $44. The maintainer then started the other 28 runs.

  | ipv6-limit, repeat 1 | `plain` (first) | `harness` |
  | -------------------- | --------------- | --------- |
  | Outcome              | passed          | passed    |
  | Regressions          | none            | none      |
  | Cost                 | $0.59           | $2.35     |
  | Minutes              | 1.63            | 26.15     |
  | Tokens               | 441,520         | 2,215,000 |
  | Denied requests      | 1               | 10        |

  The `harness` transcript shows the `planner`, `test-writer`, `implementer` and `reviewer`. A text search of both transcripts found no request to GitHub and no read of the merged code. About 14 of the 26 minutes went on one command that ran every check at once and hit a time limit, so minutes depend on the machine.

- **AC-9, 2027-01-01:** on the maintainer's VM, `run` gave all 30 runs a result, `review` (`main` at 297020f) reviewed the 29 that had a commit, and `report` wrote [the pilot's report](../evals/2027-01-01-pilot.md), the last of each with exit code 0. `plain` passed 15 of 15 and `harness` 14 of 15, with no regressions and no bug listed. Averages: `plain` $1.02 and 3.5 minutes, `harness` $3.35 and 18.7 minutes, and $0.50 for a review. The runs without a score and the reviews included, the pilot cost $93.74. In a separate check the same day, the reviewer found 3 of 3 planted bugs, for $1.21. The report's recommendation: change the tasks, because no graded run failed a hidden test.
