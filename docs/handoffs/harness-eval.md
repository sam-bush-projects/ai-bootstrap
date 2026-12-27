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

**Slice 3** (est. 380 to 450): AC-7, AC-8. `scripts/eval-review.mjs` and `scripts/eval-report.mjs`, reusing `strip()` and `runTests()`. Keep the review's cost out of each setup's cost.

Task commits in job-alerts (each task starts from the commit's parent): `ipv6-limit` fa899ea, `watch-flood` c096f30, `watch-status` 1d1d29f, `lever-feed` dbe165f, `job-links` 0c0c17b.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | merged      | claude/project-thread-l23bxe | 132 |
| 2   | in review   | claude/project-thread-t9i16r | 134 |
| 3   | not started |                              |     |

## Next session

Start line: `Build slice 3 of docs/specs/harness-eval.md`, in a new session from latest main.

Now: branch claude/project-thread-t9i16r, uncommitted none, last `pnpm check` passed, next action merge part 2 of slice 2, then AC-6 on the maintainer's machine. Slice 3 can be built before AC-6; its full pilot can't start before the maintainer's go.

Read: the spec, and `docs/testing.md`.

Lessons: after the time cap a result has `costUsd` and `tokens` `null`: the report has to handle that. If grading itself fails (exit 2, for example no registry), the session is not kept and the next `run` pays for it again. `check` printed 5 `ok` lines on the real job-alerts code on 2026-12-27. A checkout of job-alerts outside `~/job-alerts` must be added to `hide` before AC-6. `claude` isn't signed in inside a cloud container, so tests use a fake `claude` and the live procedures (AC-6, AC-9) run on the maintainer's machine. To replay a task, install with Node 26 on the starting commit. On 2026-12-27 `run --task ipv6-limit` graded both setups as passed on the real job-alerts code, with a stand-in `claude` that committed the merged change. Only the `harness` copy installs husky's hooks.
