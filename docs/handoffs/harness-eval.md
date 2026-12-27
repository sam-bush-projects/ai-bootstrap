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

**Grade**, after the session has ended: no new commit on any branch → `stopped early` (a commit in a worktree counts). Save `change.patch`. In a fresh folder from the run's `HEAD`, stripped and installed: `pnpm check`; then the starting commit's product tests (failures are `regressions`); then the hidden tests, with each hidden fixture folder deleted and replaced. Compare by file and title, so a file that doesn't load still names its tests. An install that fails while grading is an error, never a result.

**Result:** `eval-runs/results/<task>-<repeat>-<setup>.json`: `task, setup, repeat, first, outcome, success, hidden { passed, failed }, regressions, check, model, models, tokens, costUsd, minutes, denied`.

**Slice 2** (est. 330 to 400): AC-4, AC-5, AC-10. The other four tasks, `check`, caps (`--max-budget-usd` and a timer that also stops child processes), `interrupted` and `leaked`, skipping finished runs. Settle before AC-6:

- A job-alerts checkout on the maintainer's machine holds the answers: add a `hide` list of folders to the denied reads, and `~/.claude/projects`, which holds the other runs' transcripts.
- Run the starting tests on each merged commit. One that fails there would count as a regression for a correct run: ask the maintainer before leaving it out.

**Slice 3** (est. 380 to 450): AC-7, AC-8. `scripts/eval-review.mjs` and `scripts/eval-report.mjs`, reusing `strip()` and `runTests()`. Keep the review's cost out of each setup's cost.

Task commits in job-alerts (each task starts from the commit's parent): `ipv6-limit` fa899ea, `watch-flood` c096f30, `watch-status` 1d1d29f, `lever-feed` dbe165f, `job-links` 0c0c17b.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | in review   | claude/project-thread-l23bxe |     |
| 2   | not started |                              |     |
| 3   | not started |                              |     |

## Next session

Start line: `Build slice 2 of docs/specs/harness-eval.md`, in a new session from latest main.

Now: branch claude/project-thread-l23bxe, uncommitted none, last `pnpm check` passed, next action merge the slice 1 PR, then start slice 2.

Read: the spec, and `docs/testing.md`.

Lessons: `claude` isn't signed in inside a cloud container, so tests use a fake `claude` and the live procedures (AC-6, AC-9) run on the maintainer's machine. To replay a task, install with Node 26 on the starting commit. On 2026-12-27 `run --task ipv6-limit` graded both setups as passed on the real job-alerts code, with a stand-in `claude` that committed the merged change. Only the `harness` copy installs husky's hooks.
