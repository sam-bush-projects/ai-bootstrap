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

- **2, in two parts,** each its own PR.
  - **2a (AC-6, AC-7):** `eval-money.mjs`: what a session with no cost figure counts as, and what is left of the month. `scripts/eval-progress.mjs` (new): the wait, the crash count and the notice. `eval-requests.mjs`: the lock, the refusal, the checks before each session, the stop. `eval-result.mjs`: an incomplete result. `harness-eval-tasks.json`: `budgetUsd: 90`. Fixtures: `budgetUsd` in the task file, a pass at a shifted clock (`--import`, as `project.mjs` does for `Math.random`), and a pass that runs while another is in a session.
    - **Lock first, before any `gh` call:** an exclusive SQLite lock (`node:sqlite`) on `eval-runs/requests.lock`. Linux frees it when the process dies. A file with a process ID can name another process after a reboot, and the sandbox blocks Unix sockets, so `pnpm check` would fail there.
    - **No cost figure** (no result event in the transcript): the record that names the transcript, in `results/`, `reviews/` or `unscored.jsonl`, says why. `interrupted` or no record: the cost of one run of that setup. Any other outcome is the time cap: `caps.usd`, or the review's own cap. The result's spend line says how many sessions were counted that way, and the budget.
    - **Start:** already tested comes first, because it is free. Then the estimate must fit in what is left, in cents; a missing `budgetUsd` refuses. A refusal comments once, closes, and writes no `request.json`.
    - **Before each session,** in this order: the issue is still open, or the pass ends with exit 0 and the request stays as it is; fewer than three crashes; the money. A run needs the expected cost of one run with its review, a review needs more than $0 left.
    - **`progress.json`** next to `request.json`: `since` (the start of the test or the last finished session), `crashes`, `failedAt`, `error`. Written _before_ each session as one more crash, and corrected after it. So a pass that is killed, or a grading that throws, counts without more code. A missing file is a fresh start.
    - **A crash** is every interruption except one whose reason names a usage limit, credit or login: unknown errors must lead to a stop, not to paying for more. A limit neither counts nor resets the row; a finished run or review resets it. A leak repeats, and only the budget bounds it.
    - **The wait:** less than 30 minutes after `failedAt`, the pass prints `eval-requests: waiting until <time>` and exits 0. A failed comment is not a session, so the next pass posts at once.
    - **The 24-hour notice** is posted when a pass ends waiting or interrupted, never before a session that may still finish.
    - **A stop** saves `stopped: <why>` in `request.json` before it posts, so a pass in the next month posts the result and starts nothing. The comment starts with `Incomplete` and why. A stopped request is `done` but never the last tested version, so the same version can be tested again.
  - **2b (AC-8):** `scripts/eval-verdict.mjs` (new), pure: `worse(now, before, extra = [], retried = [])` takes `Row[]`s and returns the reasons, an empty list for none. `eval-result.mjs`: the first line, and a row knows why its run was stopped. `eval-requests.mjs`: the extra run.
    - **One rule for both kinds of request:** a task is worse when every `before` row of it passed, and its `now` and `extra` rows are at least two and all fail. `Eval: main` has one row per side and gets an extra run; `Eval: #<pr>` will have two per side and none.
    - **Passed:** graded, every hidden test passed, no regression. **Fails:** graded and not that, or stopped early: a harness that leaves no commit must not read as "no clear change".
    - **Totals** are `now` against `before`, never `extra`, over the tasks whose figures are known on both sides. Worse is more than 50% higher, with a tiny margin for floating point, so that exactly 50% is not.
    - **The extra run:** once all runs are reviewed, a task that passed in the last tested version and fails now gets one more, `repeat: 2, extra: true`, saved in `request.json` before it starts, so a later pass goes on with it. It goes through the same checks, and is reviewed like every run. None when nothing is compared (first test, other models). Rows, totals and models come from the first runs only, also when this version is the earlier one later. There, a task that passed only when run again still counts as passed (`retried`), or one unlucky run would hide the next version's real failure.
    - **The comment** starts with `Worse: <reasons>` or `No clear change for the worse`. With nothing to compare, or `Incomplete`, it has neither. A task that failed once and then passed gets a line that says so.
    - **Error texts** reach a public issue: one line, through `firstLine`, also for a `reason` that a session returned.
- **3 (AC-4, AC-5):** `scripts/eval-kinds.mjs` (new): what a title asks for, its run list, or why it is refused. `eval-requests.mjs`: takes every labelled issue, and a run's own commit. `eval-result.mjs`: two runs per side, and `plain`. Tests: unit tests of what can be called, and scenarios in `fixtures/harness-eval/kinds.mjs` (new). `gh.mjs` learns `GET pulls/<n>`: `{ number, merged_at, merge_commit_sha, base: { ref } }`, or a 404.
  - **Titles,** trimmed: `Eval: main`, `Eval: plain`, `Eval: #<number>`. A started request goes on from `request.json`, whatever its title says now.
  - **Refused,** each with one comment that says why, a closed issue, exit 0, no session and no `request.json`: any other title (the comment lists the three); a number that is no PR (HTTP 404); a PR that is not merged into `main`; a PR whose merge commit and that commit's first parent have the same harness version; one with no harness before it. The comment's marker holds the reason, so a reopened issue can be refused for another one. The budget check comes after these. Any other `gh` error is still exit 2. One pass answers one issue.
  - **`request.json`:** `setup` is `plain` for `Eval: plain`, which has no `commit` or `version`. A PR's has `pr: <n>`, `commit` and `version` of the merge, and `before: { commit, version }` of its first parent.
  - **Runs of a PR:** per task two pairs, each a run before and a run with the PR. A coin flip per pair (`Math.random() < 0.5`: before goes first) sets its order, as `first` does in `harness-eval`. `repeat` is 1 to 4 in the order they run, so the IDs differ. `arm` is `before` or `with`, `first` is the pair's first arm, `setup` is `current`, and `commit` is the arm's own. The list is frozen, so a later pass keeps the order. Each result has `first`, and its own `commit` and `version`.
  - **Last tested version:** `lastDone` skips a `plain` and a PR request, as it skips a stopped one. "Already tested" and the extra run are for `Eval: main` only.
  - **The result of a PR** compares `with` and `before` of the same request. One row per task, each cell adds up that side's two runs, and a line says so, instead of `One run per task`. A figure missing in one run shows as in the totals: `$1.25 (1 unknown)`. The title line names the PR, `Merged PRs in between` is the PR, and `Worse` comes from `worse` as it is.
  - **The result of `plain`** compares with the last tested version. The title line is `No harness`. It has the `One run per task` line, no `Merged PRs` line and no verdict line, neither `Worse` nor `No clear change`. With no tested version it says so.
  - **Models:** the same rule for all three: a family that both sides used has another version, then nothing is compared.
- **4:** two PRs. Part 4a: the box, the relay and the key check. Part 4b: `scripts/eval-listener.mjs` with `--install` and `--uninstall`, `docs/testing.md` (AC-10) and the `Eval:` rows of `docs/setup.md`.
  - **The box:** grading, installs and the template's own hooks run a session's code outside Claude Code's sandbox, where it could read the key file or another process's environment. So in `eval:requests` every program that works in a run's temp folder, `claude` included, runs in `bwrap`: own processes, read-only disk, empty home folder and `/run`. `spawnIn` in `eval-copy.mjs` decides it. `pnpm eval:harness` has no box.
  - **The key** stays outside the box, with `scripts/eval-proxy.mjs`: a relay on 127.0.0.1 that runs for one session. `claude` gets its address and a token that is good only there. Code in the box can make `claude` send its key to another address (`ANTHROPIC_BASE_URL` in `~/.claude.json`), so no way of handing `claude` the key itself is safe. The relay ignores `HTTPS_PROXY`.
  - **Links:** the script removes what a run left at a path before it makes a folder there. `strip` once followed such a link out of the temp folder.
  - **`sandbox.credentials`, not `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`:** the scrub forces the default permission mode, so a headless session could edit and run nothing.
  - **Tried 2027-01-02** with Claude Code 2.1.358, a fake key and a stand-in for the API: a session works through the relay, and no hook or command found the key in an environment, `/proc` or the key file. With `claude` sent to another address, that address got only the token.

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

| #   | State     | Branch                         | PR               |
| --- | --------- | ------------------------------ | ---------------- |
| 1   | merged    | `claude/project-thread-f5z6qz` | #158, #159, #161 |
| 2   | merged    | `claude/project-thread-6yhu32` | #162, #163       |
| 3   | merged    | `claude/project-thread-34r2aj` | #166             |
| 4   | in review | `claude/project-thread-1j5kq2` | #176, #180       |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Record the live run of docs/specs/harness-eval-on-request.md (AC-11)`, in a new session from latest main.

Now: branch `claude/project-thread-1j5kq2`, slice 4 part 4b (AC-9, AC-10: the listener) in review, part 4a merged, uncommitted none, last `pnpm check` passed, next action once it is merged and the maintainer did the `Eval:` rows of `docs/setup.md`: open `Eval: main` when they ask, record AC-11, then close the spec and move the follow-ups below.

Read: the spec, `docs/specs/harness-eval.md` and `docs/evals/2027-01-01-pilot.md`.

Trial of part 1a, 2027-01-01: `makeCurrent` with the harness of `d4f5401` on all five tasks. On each, job-alerts' own `pnpm check`, `slice:size`, `review:verdicts` and `handoffs` exited 0 and the tree was clean. No session ran.

Lessons: "already tested" compares the main model only, because the agents' models are known only after a run. An ungraded run shows `unknown` in the table. `docs/specs/README.md` is a copied file, so each spec index edit on `main` makes a new harness version; a test of it costs the same. `harnessVersion` needs full history, not a shallow clone. Slice 1 is estimated at the target, so let the planner split it if its own count is higher. The VM's new terminals start on Node 22 (nvm), and its `/tmp` is small and in memory: a full `/tmp` spoiled five pilot runs. So the service needs the full Node 26 path and `TMPDIR=/var/tmp`. From the spec's review, for the planner:

- Average harness and plain runs separately, the blind review's cost included.
- `leaked` runs repeat as in `harness-eval`, and count toward the budget. `Eval: plain` with no tested version says so, like a first `Eval: main`.
- If a run with its review averages more than $4.50, a PR test no longer fits in $90: ask the maintainer about the budget.

From slice 3: a PR's "before" is the first parent of its merge commit, so a PR that was merged by rebasing several commits is not tested as a whole. This repo squashes. The titles, for `docs/testing.md`: `Eval: main`, `Eval: #<pr>`, `Eval: plain`. One pass answers one issue, a refusal included.

From the review of part 2a, for a small PR after slice 4, because a pass now starts every 5 minutes:

- If fetching a repo keeps failing while `gh` works, each pass exits 2 before the 24-hour notice, so the issue stays silent. The same when the service's own `git pull` keeps failing: then no pass starts.
- A run that leaks every time repeats until the month's budget is gone.
- A request that ends in an error before it starts (git can't resolve its commit) exits 2 each time with no comment, and every later request waits behind it.

From the pilot (`docs/evals/2027-01-01-pilot.md`), open follow-ups for this spec's `review` and `report`:

- A review cost $0.50 on average, and a `harness` run with its review $3.84, under the $4.50 above.
- The tasks are too easy: no graded run failed a hidden test. Harder ones are for a later spec. Until then, expect cost, minutes and regressions to show a change, not passes.
- The reviewer listed no bug in 29 reviews, and found 3 of 3 planted bugs in a separate check. 33 of its commands in the 29 reviews were refused, mostly for a variable or a quoted brace: the prompt could tell it to write a test file instead of an inline script.
- It guessed `harness` in 28 of 29 reviews. `git status` showed an untracked `.claude/` and `.mcp.json` in 24 of them, though `review` deletes both first. Find what puts them back, and keep them out of `git status`.
- `report` counts the cost of a `stopped early` run under "Scored runs".
- The sandbox leaves an empty `.claude` folder where a command ran. One `harness` run of `lever-feed` failed its commit check on that.
- If grading itself fails (exit 2, for example no registry or a full disk), the next `run` pays for that session again. After the time cap, cost and tokens are `null`.
