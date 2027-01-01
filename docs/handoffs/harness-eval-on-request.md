---
spec: docs/specs/harness-eval-on-request.md
---

# harness-eval-on-request: handoff

## Plan

Reviewed 2027-01-01 by the main session. Tests go in `packages/harness/test/harness-eval-on-request.test.ts`: temp git repos and fakes, as in `harness-eval.test.ts`. Tests and docs count as core lines, `test/fixtures/` doesn't: keep scenario builders and fakes there.

Slice 1 is about 1,120 core lines, so it ships in three parts, each its own PR:

- **1a (AC-1, the version test of AC-2):** `scripts/eval-current.mjs` (new): which files are the harness, the `AGENTS.md` join, the commands, the format step and the harness version. `makeCopy` in `eval-copy.mjs` takes an optional step that adds files before `git add` and formats them after the install. Fixtures: a tiny template repo (`template.mjs`), a task start with an `AGENTS.md` and its own Prettier width, and `exec prettier` in the fake `pnpm`.
- **1b (rest of AC-2):** `scripts/eval-requests.mjs` (new): pick the request, freeze it, post the start comment, run and review each task, close. `scripts/eval-money.mjs` (new): the estimate. `harness-eval.mjs`: guard `main()` with `import.meta.main`, export `runOne` and `hiddenFrom`, take the bare repo apart from the results folder. `eval-review.mjs`: leave files the harness added out of the patch, or `git apply` fails on a run that edited one. `harness-eval-tasks.json`: a full model name and the harness repo. `package.json` and `AGENTS.md`: `eval:requests`; `AGENTS.md` is full (200 lines, 18,000 bytes). Fixtures: a fake `gh` with a state file.
  - **The pass:** `node scripts/eval-requests.mjs`, no flags, in a folder with `eval-runs/`. It keeps `eval-runs/repo.git` (tasks) and `eval-runs/harness.git` (the `harness` URL of the task file) and fetches both. It reads issues with `gh api repos/{owner}/{repo}/issues?labels=eval-request&state=open&per_page=100`, comments with `-X POST …/issues/<n>/comments -f body=…` and closes with `-X PATCH …/issues/<n> -f state=closed`. An interrupted or leaked run or review ends the pass with exit 1, and the next pass goes on from it.
  - **Results** carry `setup: "current"`, `commit`, `version` and the model. `request.json` has the same plus the run list, and `done` once finished.
  - **The reviewer's patch** must apply to `plain`. Leave out every harness file, and take the harness commands out of a changed `package.json` before the diff. Otherwise `git apply` fails on a run that was already paid for.
- **1c (AC-3):** `scripts/eval-result.mjs` (new): the comment. `eval-money.mjs`: the month's spend. `eval-requests.mjs`: post once, save `done`, find the last tested version. No `Worse` line yet: that is AC-8.
  - **The comment**, in this order: the title line with the version and its commit; for a comparison, the earlier version and its date; one table row per task (hidden tests, regressions, confirmed bugs, cost, minutes, each as `now (before)`); a totals row; `One run per task: only big changes show.`; the merged PRs between the two versions, from `(#n)` in the first-parent subjects; the models of each side; the month's spend.
  - **Cost** is the run plus its review. **Minutes** are the run's only. A missing cost shows as `unknown`, and totals say how many are missing.
  - **No comparison:** the same table with one number per cell, and one line that says why.
  - **Months** are the machine's, as in `report`. A transcript belongs to the month of the time in its name.

Design, for every slice:

- **Version by content:** walk `main`'s first parents and compare the measured content with the parent's: blob IDs, `AGENTS.md` without the five sections, the copied commands. A dependency bump then doesn't count.
- **Copy with git**, not `write()`, which drops the executable bit of `.claude/hooks/run.sh`.
- **One folder per request**, `eval-runs/requests/<issue>/`, with `request.json`, `results/`, `reviews/` and `transcripts/`, so the pilot's `report` never sees these runs. `request.json` freezes commit, version, model and the run list `[{ task, repeat, arm, setup, commit }]`, so slice 3 only makes other lists.
- **Finish order:** post the result, save `done` with the comment's URL, close the issue. A hidden marker in the comment, counted only on comments by the signed-in `gh` user, keeps a crash from posting twice.
- **Spend** is read from the transcripts (time in the name, cost in the result event), so it includes sessions whose grading failed.
- `gh` gets the full environment, because `childEnv()` drops its token.

Later slices:

- **2, in two parts:** 2a AC-6 and AC-7 (`budgetUsd`, a lock that checks its process still runs, the 30-minute wait, the crash count, the 24-hour notice, an open-issue check before each session); 2b AC-8 (a pure verdict function and the extra run). A failed grading must count as a crash, or a full disk pays for the same session every 5 minutes.
- **3:** titles, run lists, the coin flip and the refusals in `eval-requests.mjs`; two runs per side in `eval-result.mjs`. "Before" is the merge commit's first parent; "changed no harness file" means both have the same version.
- **4:** `scripts/eval-listener.mjs` (new), the key check, `docs/testing.md`, `docs/setup.md`. The service also needs `PATH`, with Node 26's folder first. Make the key file optional in the unit, so a missing key reaches the pass, which comments and closes. Hide the key in `claudeArgs`, because `plain` has no `.claude/settings.json`; hooks may run outside the sandbox.

Answers to the plan's questions:

- **Different models:** a family that both versions used (Opus, Sonnet, Haiku) has another version. The maintainer chose this on 2027-01-01; the spec's Decisions has it.
- **Starting costs:** $4 with a harness, $2 without. With its review, a pilot run cost $3.84 and $1.52, and the spec lets the pilot raise them. Part 1b updates the spec's estimate of `Eval: plain` to $10.
- **Budget run out during a test:** when the next run's expected cost no longer fits.
- **Model:** `claude-opus-5-6`, what the alias `opus` meant in the pilot.

Not measured, as the spec says: the template's commit hooks, because `current` has no `simple-git-hooks` setup.

What the trial of 2026-12-31 did to put the harness of `121b870` on each of the five tasks:

- Start from `makeCopy(bare, dir, task, "plain")`, then write the harness files of the wanted commit over it.
- **In:** `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.github/security-paths.txt`, `.github/pull_request_template.md`, `scripts/` except `eval-*` and `harness-eval*`, `docs/` guides and examples, the `_template.md` files of specs, handoffs and briefs, and `docs/specs/README.md`.
- **Out:** every other spec, handoff, retro and brief, `docs/setup.md`, `docs/github/`, `docs/harness-*.md` and `packages/harness`.
- **`AGENTS.md`:** split at `## ` headings. Status, Commands, Architecture map and Golden slice come from the task's own `AGENTS.md` at its starting commit. Product gets the text above that file's first `## ` heading.
- **`package.json`:** add each template command that starts with `node scripts/`, except `check` and the eval's, over the task's own ones.
- Format the added files and `package.json` with the task's Prettier, whose line width differs: unformatted, the task's `pnpm check` fails.
- Put everything in the one starting commit and move `origin/main` to it: `review:verdicts` exits 2 without a committed `.github/security-paths.txt`.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in review   | `claude/project-thread-f5z6qz` |     |
| 2   | not started |                                |     |
| 3   | not started |                                |     |
| 4   | not started |                                |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 2 of docs/specs/harness-eval-on-request.md`, in a new session from latest main.

Now: branch `claude/project-thread-f5z6qz`, parts 1a (#158) and 1b (#159) merged, part 1c in review, uncommitted none, last `pnpm check` passed, next action build slice 2 from latest main once 1c is merged.

Read: the spec, `docs/specs/harness-eval.md` and `docs/evals/2027-01-01-pilot.md`.

Trial of part 1a, 2027-01-01: `makeCurrent` with the harness of `d4f5401` on all five tasks. On each, job-alerts' own `pnpm check`, `slice:size`, `review:verdicts` and `handoffs` exited 0 and the tree was clean. No session ran.

Lessons: "already tested" compares the main model only, because the agents' models are known only after a run. An ungraded run shows `unknown` in the table. `request.json` has no kind yet: slice 3 adds it, so `lastDone` skips PR and `plain` requests. `docs/specs/README.md` is a copied file, so each spec index edit on `main` makes a new harness version; a test of it costs the same. `harnessVersion` needs full history, not a shallow clone. Slice 1 is estimated at the target, so let the planner split it if its own count is higher. The VM's new terminals start on Node 22 (nvm), and its `/tmp` is small and in memory: a full `/tmp` spoiled five pilot runs. So the service needs the full Node 26 path and `TMPDIR=/var/tmp`. From the spec's review, for the planner:

- Average harness and plain runs separately, the blind review's cost included.
- Until slice 4 adds the key check, don't run `pnpm eval:requests` by hand without a key: it would use the signed-in plan.
- Look up in Claude Code's docs how to keep `ANTHROPIC_API_KEY` from the session's commands (the environment variables page has a section on the subprocess environment scrub), and that it works with the eval's sandbox flags.
- `leaked` runs repeat as in `harness-eval`, and count toward the budget. `Eval: plain` with no tested version says so, like a first `Eval: main`.
- If a run with its review averages more than $4.50, a PR test no longer fits in $90: ask the maintainer about the budget.

From the security review of slice 1, older gaps for slice 4, which brings the API key:

- Grading runs the session's code (`pnpm install`, `check`, tests) outside the sandbox as the maintainer's user, so it could read the key from a file or from `/proc`. A separate user or a container would close it. Tell the maintainer before the key exists.
- In `plain` and review sessions the key is visible to sandboxed commands: put the rule that hides it in `claudeArgs`.
- `~/.config/gh` is not in the task file's `hide` list.

From the pilot (`docs/evals/2027-01-01-pilot.md`), open follow-ups for this spec's `review` and `report`:

- A review cost $0.50 on average, and a `harness` run with its review $3.84, under the $4.50 above.
- The tasks are too easy: no graded run failed a hidden test. Harder ones are for a later spec. Until then, expect cost, minutes and regressions to show a change, not passes.
- The reviewer listed no bug in 29 reviews, and found 3 of 3 planted bugs in a separate check. 33 of its commands in the 29 reviews were refused, mostly for a variable or a quoted brace: the prompt could tell it to write a test file instead of an inline script.
- It guessed `harness` in 28 of 29 reviews. `git status` showed an untracked `.claude/` and `.mcp.json` in 24 of them, though `review` deletes both first. Find what puts them back, and keep them out of `git status`.
- `report` counts the cost of a `stopped early` run under "Scored runs".
- The sandbox leaves an empty `.claude` folder where a command ran. One `harness` run of `lever-feed` failed its commit check on that.
- If grading itself fails (exit 2, for example no registry or a full disk), the next `run` pays for that session again. After the time cap, cost and tokens are `null`.
