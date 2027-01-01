---
status: draft # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2026-12-31
---

# harness-eval-on-request: measure the current harness when the maintainer says so

## Problem

The maintainer starts eval runs by pasting commands on the VM, and restarts them after each problem. The eval also can't see new work: it tests the harness that job-alerts had in late December. The maintainer wants to say "test the harness" and get a comparison with the previous version, with nothing running unless they asked.

## Scope

**In:**

- A third setup, `current`: the `ai-bootstrap` harness of a given commit, put on a task's starting code.
- Three kinds of request, each a GitHub issue: the harness on `main`, one pull request, or no harness.
- A listener on the "claude" VM that runs a request and posts the result on its issue.
- A monthly budget.

**Out:** (each item says where it goes instead)

- Tests on a schedule or after a merge → not planned. The maintainer decides when to test.
- Blocking a merge on a result → not planned. A few runs can be unlucky.
- Harder or more tasks → a later spec, after the pilot's report. All 12 pilot runs graded so far passed, so these tasks show cost and breakage better than quality.
- Running it in GitHub Actions → not planned. The runs need the VM, and GitHub advises against a self-hosted runner on a public repo.
- Porting to the other repos → not needed. The template sync ledgers record it as not applicable.

## Behaviour

### Asking for a test

The maintainer asks in a project thread, or opens the issue themselves. An agent opens one only when the maintainer asked for that test. `docs/testing.md` says so and has the command. The issue has the label `eval-request` and one of these titles:

| Title         | Runs                                                                                                        | Estimate today |
| ------------- | ----------------------------------------------------------------------------------------------------------- | -------------- |
| `Eval: main`  | Each task once with the harness on `main`, compared with the last tested version.                           | $12 to $19     |
| `Eval: #<pr>` | Each task twice with the harness just before that merged PR, and twice with it. A coin flip sets the order. | $45 to $75     |
| `Eval: plain` | Each task once with no harness, compared with the last tested version.                                      | about $4       |

The estimates come from the pilot's first 12 runs and leave out the blind reviews.

Only people with write access can add a label, so a stranger can't start a test. An issue without the label is ignored. Closing the issue stops the test before its next run.

### The `current` setup

It starts from the `plain` copy of `harness-eval` and adds, from one `ai-bootstrap` commit:

- `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.github/security-paths.txt`, the pull request template, and `scripts/` with its `package.json` commands, except `check` and the eval's own scripts;
- `docs/`, but only the guides, the templates and `docs/specs/README.md`. Specs, handoffs, retros, briefs and the setup ledger stay out.

`AGENTS.md` keeps the task's own sections where the template describes only itself: the product text, Status, Commands, Architecture map and Golden slice. So a change to those five sections of the template is not measured. `packages/harness` stays out, because it tests the template's own files. The added files are formatted with the task's Prettier, and everything goes in the one starting commit.

The **harness version** is the last `main` commit that changed one of these files. Session, sandbox, caps, hidden tests and grading are those of `harness-eval`.

### One pass

`pnpm eval:requests` takes the oldest open request, or goes on with the one it had started. With none it starts no session, prints `eval-requests: no request` and exits 0. A second pass that starts meanwhile prints `eval-requests: already running` and exits 0.

When it starts a request, it comments with the number of runs and the estimated cost. When it is done, it posts the result and closes the issue.

### The result

- One row per task: hidden tests, regressions, confirmed bugs from the blind review, cost and minutes, each next to the other version's.
- The totals, the PRs merged between the two versions, the models used, and the month's spend.
- For one run per task, the line `One run per task: only big changes show.`
- The model is a full model name in the task file, not an alias. When the models differ from the compared version's, the result says so and compares nothing.
- The first `Eval: main` has nothing to compare with, and says so.

It starts with `Worse`, and why, when either is true. Otherwise it starts with `No clear change for the worse`.

- A task that passed in the compared version fails a hidden test or has a regression, and does so again when it is run once more.
- The total cost, or the total minutes, is more than 50% higher.

`Eval: plain` has no such line, because it is not a new version.

### Money and failures

- **Budget:** a request whose estimate doesn't fit in what is left of this calendar month's budget starts no session. The issue says why and is closed. If the budget runs out during a test, it stops, posts what it has as incomplete, and closes the issue. Nothing goes on by itself next month. Blind reviews count, and a run with no cost figure counts as its $30 cap.
- **Interrupted:** after a usage limit, login error or crash, the next pass repeats that run only. After 24 hours without a finished run it says so on the issue, once, with the last error.
- **Login:** with `ANTHROPIC_API_KEY` set, `claude -p` always uses it. Without it, runs use the signed-in plan.

### The listener

`pnpm eval:requests --install` writes a systemd user service and a timer that starts a pass every 5 minutes. Looking for a request uses no model and costs nothing. The service pulls `main` first, so it runs only merged code. It uses the Node binary that ran `--install`, `TMPDIR=/var/tmp`, and reads the key from `~/.config/harness-eval/env`, a file outside every repo that the eval sessions can't read. `--uninstall` removes both.

## Acceptance criteria

Tests use temp git repos and a fake `claude`, `gh` and `systemctl`, so they spend nothing. Test file: `packages/harness/test/harness-eval-on-request.test.ts`.

- **AC-1:** Given a task and an `ai-bootstrap` commit, when the `current` copy is made, then it has that commit's files listed above and none of those left out, `AGENTS.md` has the task's own five sections and the template's other ones, there is one commit, and the tree passes the task's format check. — `harness-eval-on-request.test.ts`
- **AC-2:** Given an open, labelled `Eval: main`, when a pass runs, then each task has one graded result that names the harness version and the models, and the issue is closed. Given no labelled request, also right after a merge that changed the harness, then the pass starts no session, prints `eval-requests: no request` and exits 0. — `harness-eval-on-request.test.ts`
- **AC-3:** Given two tested versions, when the second finishes, then one comment has the parts listed under The result with the right numbers. Given no earlier version, or different models, then it says so and compares nothing. A pass that ends before the comment is posted posts it next time, once. — `harness-eval-on-request.test.ts`
- **AC-4:** Given `Eval: #<pr>` for a merged PR that changed the harness, when a pass runs, then each task has two results for the commit before the merge and two for the merge. Given an open PR, one that changed no harness file, or a title that is none of the three, then no session starts, and the issue says why and is closed. — `harness-eval-on-request.test.ts`
- **AC-5:** Given `Eval: plain`, when a pass runs, then each task has one new `plain` result next to the last tested version's, and no `Worse` line. — `harness-eval-on-request.test.ts`
- **AC-6:** Given a request whose estimate doesn't fit in the month's budget, then no session starts, and the issue says why and is closed. Given a budget that runs out during a test, then no further session starts, the partial result is marked incomplete and the issue is closed. A pass in the next month starts nothing. A run with no cost counts as its cap. — `harness-eval-on-request.test.ts`
- **AC-7:** Given an interrupted run, when the next pass starts, then it repeats only that run. Given 24 hours without a finished run, then the issue has one comment with the last error, and later passes add none. Given an issue closed by hand, then no further session starts for it. Given a pass that is still running, a second exits 0 without a session. — `harness-eval-on-request.test.ts`
- **AC-8:** Given a task that passed before and now fails twice, or a total more than 50% higher, then the result starts with `Worse` and names why. Given a task that fails once and then passes, or a total exactly 50% higher, then it doesn't. — `harness-eval-on-request.test.ts`
- **AC-9:** Given `--install`, then the service and the 5-minute timer have the Node path, `TMPDIR`, the key file and the pull described above, the timer is enabled, and no key is printed or written. A second `--install` changes nothing. `--uninstall` removes both. Without systemd it prints why and exits 2. — `harness-eval-on-request.test.ts`
- **AC-10:** Given `docs/testing.md`, then it has the three titles, the label and the command that opens a request, and says that an agent opens one only when the maintainer asked for that test. — `harness-eval-on-request.test.ts`
- **AC-11 (live procedure):** Given the setup below on the "claude" VM, when the maintainer says "test the harness" in a project thread, then the agent opens `Eval: main`, and the issue gets a start comment within 10 minutes, then a result for all five tasks, and is closed. The Console shows the cost on the API key, and the maintainer ran nothing on the VM. — results recorded below.

## Slices

| #   | ACs                | What ships                                                                                            | Est. core lines |
| --- | ------------------ | ----------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3   | Walking skeleton: a pass answers `Eval: main` with the current harness's result next to the last one. | 400             |
| 2   | AC-6, AC-7, AC-8   | Requests that are safe to leave alone: a budget, restarts, a stop, and a clear `Worse`.               | 330             |
| 3   | AC-9, AC-10, AC-11 | The listener. From here on, saying "test the harness" is enough.                                      | 230             |
| 4   | AC-4, AC-5         | Testing one pull request, and the check with no harness.                                              | 250             |

Size signs: slice 2 joins the budget, restarts and the verdict, because each decides whether a test goes on or what the maintainer is told. Slice 4 joins two requests, because both only choose which runs to do.

## Open questions

- **How does a request reach the VM?** → default: A.

  | Option                                                                         | Basis    | Evidence                                                                                                        | Source |
  | ------------------------------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. A listener that looks for a request issue every 5 minutes (recommended)** | judgment | Works from any thread or phone, and goes on by itself after a usage limit or a restart. Needs a one-time setup. |        |
  | B. The agent starts it through a remote session on the VM                      | judgment | No listener. It needs a live connection to the VM for each start, and someone to restart it after a reboot.     |        |

- **What is the monthly budget?** → default: A.

  | Option                   | Basis              | Evidence                                                                                                                                                                                               | Source                                                                                           |
  | ------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
  | **A. $90 (recommended)** | practice, judgment | Max includes $100 of API credits a month, Ultra $200. Pilot harness runs cost $2.31 to $3.77 each, so $90 covers about four `Eval: main` tests, or one test of a PR and one of `main`, before reviews. | https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans |
  | B. $180                  | practice           | Fits Ultra's $200.                                                                                                                                                                                     | https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans |
  | C. No key, use the plan  | practice           | Signed in with the plan, `claude -p` draws from the same usage limit as the maintainer's own work.                                                                                                     | https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan   |

- **How much more cost or time counts as worse?** → default: A.

  | Option                            | Basis    | Evidence                                                                                                                                    | Source |
  | --------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. 50% in total (recommended)** | judgment | Harness runs of one pilot task ranged from $2.31 to $3.77, a 63% spread. A total over five tasks varies less, so 50% should rarely be luck. |        |
  | B. 25% in total                   | judgment | Finds smaller changes, but would probably say `Worse` for luck alone.                                                                       |        |

- **Does each run get a blind review?** → default: A.

  | Option                    | Basis    | Evidence                                                                                                                                      | Source |
  | ------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. Yes (recommended)**  | judgment | All 12 pilot runs graded so far passed their hidden tests, so bugs are the likeliest quality signal. The pilot's reviews will show the price. |        |
  | B. Only when testing a PR | judgment | Cheaper, but `Eval: main` would say almost nothing about quality.                                                                             |        |

## Decisions

Product-owner decisions, dated.

- 2026-12-31: tests run only when the maintainer says so, not on a weekly schedule. This replaced the first draft's weekly timer.
- 2026-12-31: compare with the previous harness version, and with no harness now and then.
- 2026-12-31: pay with the plan's monthly API credits.
- 2026-12-31: a bad result never blocks a merge.
- 2026-12-31: build it after slice 3 of `harness-eval`.

## Dependencies

- Brief: `docs/briefs/harness-eval-on-request.md`.
- `harness-eval` slice 3 merged (`review` and `report`), and its pilot finished.
- On the "claude" VM: `gh` signed in, and what `harness-eval` needs. Human steps, each a row in `docs/setup.md` when its slice ships:
  - claude.ai, Settings, Billing, API credits: link a Console organization. It can't be changed later without support.
  - In the Console: a workspace with a monthly spend limit, and an API key in it. Leave auto-reload off.
  - `mkdir -p -m 700 ~/.config/harness-eval && (umask 077; read -rsp 'API key: ' k && printf 'ANTHROPIC_API_KEY=%s\n' "$k" > ~/.config/harness-eval/env)`
  - `gh label create eval-request`
  - `sudo loginctl enable-linger "$USER"`, so the listener runs with nobody signed in.
  - In a clone used for nothing else: `pnpm eval:requests --install`

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.

- **Before the build, 2026-12-31:** a trial put the harness of `121b870` on the starting code of all five tasks as described under The `current` setup. On each, job-alerts' own `pnpm check` passed, and `pnpm slice:size`, `pnpm review:verdicts` and `pnpm handoffs` exited 0. No session ran.
