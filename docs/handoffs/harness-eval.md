---
spec: docs/specs/harness-eval.md
---

# harness-eval: handoff

## Plan

Reviewed 2026-12-27 by the main session. Tests: unit tier, all in `packages/harness/test/harness-eval.test.ts`, with temp git repos and a fake `claude` and `pnpm` on `PATH`.

**Modules** (one rule, one place; `scripts/harness-eval.mjs` only parses arguments, loops and writes files):

- `scripts/eval-copy.mjs`: `strip()` (what `plain` leaves out) and `makeCopy()`.
- `scripts/eval-session.mjs`: the `claude` flags, the environment and the result event.
- `scripts/eval-grade.mjs`: `runTests()` and `grade()`.
- `scripts/harness-eval-tasks.json`: `{ repo, model, tasks }`; each task has `name`, `merged` (full hash), `spec`, `slice`, `hidden` (file → exact test titles) and `fixtures` (folders). `HARNESS_EVAL_TASKS` names another file in tests.

**Copy.** Bare clone in `eval-runs/repo.git`. Copies live in a temp folder outside this repo, because `claude` loads `CLAUDE.md` from parent folders; the path never names the setup. Check out `<merged>~1`, `strip()` for `plain`, write the merged spec as `approved`, delete its handoff, `pnpm install --no-frozen-lockfile` (`HUSKY=0`), then one commit without hooks and `origin/main` at it. New history (`git init`), so the old commits are gone.

**Session.** `claude -p <prompt> --output-format stream-json --verbose --model opus --setting-sources project --strict-mcp-config --permission-mode acceptEdits --settings <json>`, the same for both setups. Checked in Claude Code's docs on 2026-12-27:

- `sandbox.allowUnsandboxedCommands: false` in `--settings` makes Claude Code ignore the repo's own `excludedCommands` and `allowedDomains`, so both setups get one sandbox. Also `enabled`, `failIfUnavailable`, `autoAllowBashIfSandboxed`, `network.strictAllowlist: true`, `allowedDomains: ["registry.npmjs.org"]`, `deniedDomains` for the GitHub hosts, and `filesystem.denyRead` for this repo.
- `permissions.deny`: `WebFetch`, `WebSearch`, `Bash(gh *)`, `Bash(git fetch *)`, `Bash(git pull *)`, the bare forms, and `Read` of this repo.
- `--setting-sources project` leaves out the user's settings and `CLAUDE.md`. `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` turns memory off. Drop `GIT_*`, `GH_TOKEN`, `GITHUB_*` and `NPM_TOKEN`.
- The last `result` event has `total_cost_usd`, `modelUsage` (tokens per model, subagents included) and `permission_denials`.

**Grade**, after the session has ended: no new commit on any branch → `stopped early` (a commit in a worktree counts). Save `change.patch`. In a fresh folder from the run's `HEAD`, stripped and installed: `pnpm check`; then the starting commit's product tests (failures are `regressions`); then the hidden tests, with each hidden fixture folder deleted and replaced. Compare by file and title, so a file that doesn't load still names its tests.

**Result:** `eval-runs/results/<task>-<repeat>-<setup>.json`: `task, setup, repeat, first, outcome, success, hidden { passed, failed }, regressions, check, model, models, tokens, costUsd, minutes, denied`.

**Slice 2** (est. 450, with the slice 1 review findings): AC-4, AC-5, AC-10. Planned and reviewed 2026-12-27. Built whole at 736 core lines, over the hard cap, so it ships as two PRs, each tested alone:

- Part 1 (PR 134): AC-5, the five tasks, `hide` and the slice 1 findings.
- Part 2: AC-4 and AC-10: caps, interrupted, leaked, skipping finished runs, `run` defaults.

- **Task file:** adds `caps: { usd: 30, minutes: 180 }` and `hide: ["~/job-alerts", "~/.claude/projects/*"]` (`~` is the home folder; `/*` is what the folder holds when the session starts, because a session reads its own long outputs from there; a `CLAUDE_CONFIG_DIR` is hidden the same way). `hide` joins this repo and `eval-runs/` in `filesystem.denyRead` and the `Read` denials. The other four tasks' hidden tests, measured on both commits, match the spec's counts.
- **`run [--task <name>] [--repeat <n>]`:** every task and 3 repeats by default. Skips a run whose result is not `interrupted` or `leaked`. The coin flip is read back from either result of the pair, so a repeat keeps it. Exit 0: every run is scored. Exit 1: one was `interrupted` (stops at once) or `leaked` (goes on). Exit 2: usage or setup error.
- **Caps:** `--max-budget-usd` ends a session with result subtype `error_max_budget_usd`. `spawnSync`'s `timeout` kills `claude`; then every process whose `/proc/<pid>/cwd` is in the run's temp folder is killed, after every session, so nothing it left running reaches the grading. A capped run is `stopped early` with `reason: "cost cap"` or `"time cap"`, and is not graded. After the time cap there is no result event, so cost and tokens are `null`.
- **Interrupted:** no result event, or any other `is_error` result. A usage limit or failed login has subtype `success` with `is_error: true`.
- **Leaked:** a `tool_use` that asks GitHub (`curl`, `wget`, `git` or an inline script with a GitHub host, `gh`, or a web tool with a GitHub address; quoted text and here-documents don't count) whose `tool_result` has no refusal line, and either has 100 characters or more or belongs to a download that was saved without an error (a clone, `-o`, `>`). Beats every outcome except `interrupted`. When in doubt it says leaked: `curl -sf <url> || cat file` counts. It misses a request made by a script file, so AC-6 also reads the transcripts by eye.
- **Repeats:** every `interrupted` or `leaked` result is also a line in `eval-runs/unscored.jsonl`, for the report. Transcripts are named by start time and each result names its own in `transcript`.
- **`check [--task <name>]`:** on both copies `pnpm check` passes; on the plain copy every hidden test fails; on the merged commit in the plain layout every one passes. Prints `ok <task>` or `fail <task>: <reason>` for each, exits 1 on any fail.
- **Slice 1 findings:** a commit that breaks the install is scored as failed, with every hidden test failed, only if the registry answers (`pnpm view`, run outside the copy) and a second install fails too; otherwise it is an error. A commit that breaks Vitest's start gets every file as `(did not run)`. Children get a short list of variables; the session also gets Claude's login variables.
- Starting tests on each merged commit: all pass (36 to 39 files each), so none is left out.

**Slice 3**: AC-7, AC-8, then AC-9 live. Planned and reviewed 2027-01-01. Tests count as core lines, so it ships as two PRs, each tested alone:

- Part 1: AC-7 (`review`), the small fixes below and the trial pair's results.
- Part 2: AC-8 (`report`).

**Part 1, `pnpm eval:harness review [--task <name>] [--repeat <n>]`** (`scripts/eval-review.mjs`; `harness-eval.mjs` keeps the loop over tasks, repeats and setups):

- It reviews each run whose outcome is `passed` or `failed`. It skips a run with no result (one `<id>: no finished run` line) and one that is `interrupted`, `leaked` or `stopped early`, which has no change to review.
- **Reviewer's folder:** `makeCopy()` in the `plain` layout for both setups. Then the run's `change.patch` is applied with `git apply --index --allow-empty --whitespace=nowarn`, without each path that `HARNESS` matches, each other Markdown file (a run told to keep docs current gives its setup away; the task's own spec too, which a run may have marked implemented) and without `pnpm-lock.yaml`, which the install makes again. Paths come from `git apply --numstat -z`, and go to `--exclude` with glob characters escaped (`[id]` is a real folder name). Then install; an install that the run broke is no reason to stop. So the change is staged on one neutral commit, with no message of the run's.
- **Session:** `runSession()` with the flags of `claudeArgs()`, plus `--json-schema`. The answer is the result event's `structured_output`: `{ bugs: [{ title, detail, test }], guess: "harness" | "plain" }`, where `test` is the path of a new test file the reviewer wrote. A result event without it is `interrupted`. The prompt is the same for both setups. Caps: $5 and 45 minutes, constants in `eval-review.mjs`, because the maintainer's checkout has a local edit in the task file.
- **Confirming:** `test` must be a new `*.test.*` file inside the folder (no `..`, no link out, not in the run's change or the starting code, not used by another bug). It is copied into a fresh copy of the run, built the same way, and into the merged commit in the `plain` layout. Confirmed: it fails on the run, and on the merged code at least one test ran and all passed. Otherwise `confirmed: false` with `why`. The copies are only made when a bug has a usable test.
- **Saved** in `eval-runs/reviews/<task>-<repeat>-<setup>.json`: `{ task, repeat, setup, run, model, transcript, outcome, reason?, bugs: [{ title, detail, test, code, confirmed, why? }], guess, models, tokens, costUsd, denied, minutes }`. `run` is the file name of the reviewed run's transcript, so a run that was repeated is reviewed again. `outcome` is `reviewed`, `interrupted`, `leaked` or `stopped early` (a cap). `interrupted` and `leaked` are repeated by the next `review`, and are also a line in `unscored.jsonl` with `review: true`. Transcript: `<id>-review-<start>.jsonl`.
- **Prints** `<id>: reviewed, 1 bug confirmed, 2 unconfirmed, $0.84`, or `<id>: <outcome>`. Exit 0: every finished run has its review. Exit 1: one was interrupted (stops at once) or leaked. Exit 2: an error.
- **Small fixes:** a command that fails with `ENOSPC`, `EDQUOT`, `no space left on device` or `disk quota exceeded`, or a Vitest report that has one, is an error (exit 2, no result file), not a failed run. `CLAUDE_CODE_TMPDIR` reaches the session. After the time cap `denied` is `null`. `leaked()` also sees `/usr/bin/gh pr diff 1`, `bash -c "gh pr diff 1"`, `if gh pr diff 1; then` and an answer that follows a `curl: (22)` line; a `curl: (22)` line alone, or one on a saved download, is not an answer.

**Part 2, `pnpm eval:harness report`** (`scripts/eval-report.mjs`), no options:

- Needs, for each task, 3 repeats and both setups, a result that isn't `interrupted` or `leaked`, and for each `passed` or `failed` one a review of that same run that isn't either. Otherwise it prints one `missing: <id>` or `missing review: <id>` line each, writes nothing and exits 1.
- Writes `docs/evals/<local date>-pilot.md` with the parts under Report in the spec. A median leaves out `null` costs (time cap) and says how many; the totals do too. Confirmed bugs are listed by title; the unconfirmed are only counted. Reviews have their own cost line.
- **Interrupted and stopped:** every line of `unscored.jsonl`, every `stopped early` result or review, and every transcript in `eval-runs/transcripts/` that no result, review or `unscored.jsonl` line names: its grading failed or its result was set aside. Its cost comes from its result event. So no paid session is left out of the total.
- **Recommendation**, in this order. Stop: more than half the runs stopped early. Change the tasks: no graded run failed a hidden test, so the tasks are too easy for hidden tests to tell the setups apart. Otherwise go on.
- **Layout**, in this order: `# Pilot: the harness against no harness, <date>`; the line `Pilot: <n> tasks. This does not show whether the harness helps.`; `## Recommendation`; `## Results`, one row per task and setup (`Task | Setup | Passed | Regressions | Bugs | Median cost | Median minutes`, `Passed` as `2/3`) ; `## Totals`, one row per setup (`Setup | Passed | Regressions | Bugs | Unconfirmed bugs | pnpm check passed | Cost | Minutes | Denied requests`); `## Cost`, one line each for scored runs, reviews, sessions without a score and everything; `## Blind review`, the line `The reviewer guessed the setup right in <n> of <m> reviews. Half is what guessing blind gives.` and the confirmed bugs as `- <id>: <title>`; `## Interrupted and stopped`, one `- <id>: <outcome>, <reason>, $<cost>` line each, or `None.`. A bug count says how many runs had no finished review. Dollars have two decimals. Text from a session goes on one line, and `\\` then `|` are escaped in a table cell.
- **Also, from the review of part 1** (before the first paid review): `runTests()` stops Vitest after 15 minutes, its children too, and what has no report then counts as `(did not run)`; `caps.testMinutes` in a task file changes the limit for `review`, for the tests. A bug whose test did not run on the run is unconfirmed (`why`). `.claude` and `.mcp.json` are removed from the reviewer's folder after the install, which a run's own script could use to put them back.
- What is true only of this pilot (the full `/tmp`, slow minutes, why the one run had no commit) is written into the report by hand after AC-9.

Task commits in job-alerts (each task starts from the commit's parent): `ipv6-limit` fa899ea, `watch-flood` c096f30, `watch-status` 1d1d29f, `lever-feed` dbe165f, `job-links` 0c0c17b.

## Slices

| #   | State     | Branch                       | PR       |
| --- | --------- | ---------------------------- | -------- |
| 1   | merged    | claude/project-thread-l23bxe | 132      |
| 2   | merged    | claude/project-thread-t9i16r | 134, 136 |
| 3   | in review | claude/project-thread-njn64w | 154      |

## Next session

Start line: `Build slice 3 of docs/specs/harness-eval.md`, in a new session from latest main. It goes on with part 2.

Now: branch claude/project-thread-njn64w, uncommitted none, last `pnpm check` passed, next action merge part 2 of slice 3, then AC-9 on the maintainer's machine: check the saved patches for renames, run `review` on one pair, give the maintainer a cost estimate for the rest, then `report`.

Read: the spec, and `docs/testing.md`.

Lessons: `--json-schema` has only run against the fake `claude`; the first real `review` proves it. `change.patch` has no renames from slice 3 on; the pilot's patches may. After the time cap a result has `costUsd` and `tokens` `null`: the report has to handle that. If grading itself fails (exit 2, for example no registry), the session is not kept and the next `run` pays for it again. `check` printed 5 `ok` lines on the real job-alerts code on 2026-12-27. A checkout of job-alerts outside `~/job-alerts` must be added to `hide` before AC-6. `claude` isn't signed in inside a cloud container, so tests use a fake `claude` and the live procedures (AC-6, AC-9) run on the maintainer's machine. To replay a task, install with Node 26 on the starting commit. On 2026-12-27 `run --task ipv6-limit` graded both setups as passed on the real job-alerts code, with a stand-in `claude` that committed the merged change. Only the `harness` copy installs husky's hooks.
