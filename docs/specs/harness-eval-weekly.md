---
status: draft # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2026-12-31
---

# harness-eval-weekly: measure each new harness version without anyone running it

## Problem

The maintainer starts every eval run by hand, and the eval can't see new work: it tests the harness that job-alerts had in late December. So nobody knows whether a new harness feature helps, costs more or breaks something. The maintainer needs the current `ai-bootstrap` harness measured every week, on its own.

## Scope

**In:**

- A third setup, `current`: the `ai-bootstrap` harness of a given commit, put on a task's starting code.
- `pnpm eval:weekly`, one pass that does whatever is due, and a timer on the "claude" VM that starts it every hour.
- Results on GitHub, an issue for a bad result, and a monthly budget.
- A deeper test of one pull request, on request.

**Out:** (each item says where it goes instead)

- Blocking a merge on a result → not planned. A few runs can be unlucky.
- Harder or more tasks → a later spec, after the pilot's report. All 12 pilot runs graded so far passed, so these tasks show cost and breakage better than quality.
- Running it in GitHub Actions → not planned. The runs need the VM, and GitHub advises against a self-hosted runner on a public repo.
- Porting to the other repos → not needed. The template sync ledgers record it as not applicable.

## Behaviour

### The `current` setup

It starts from the `plain` copy of `harness-eval` and adds, from one `ai-bootstrap` commit:

- `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.github/security-paths.txt`, the pull request template, and `scripts/` with its `package.json` commands, except `check` and the eval's own scripts;
- `docs/`, but only the guides, the templates and `docs/specs/README.md`. Specs, handoffs, retros, briefs and the setup ledger stay out.

`AGENTS.md` keeps the task's own sections where the template describes only itself: the product text, Status, Commands, Architecture map and Golden slice. So a change to those five sections of the template is not measured. `packages/harness` stays out, because it tests the template's own files. The added files are formatted with the task's Prettier, and everything goes in the one starting commit.

The **harness version** is the last `main` commit that changed one of these files. Session, sandbox, caps, hidden tests and grading are those of `harness-eval`.

### One pass

`pnpm eval:weekly` does this, then exits. A second pass that starts meanwhile prints `eval-weekly: already running` and exits 0.

1. Finish a measurement that was interrupted.
2. Otherwise start a requested deep test, oldest first.
3. Otherwise, from Saturday 00:00 UTC, start this week's measurement if the harness version is not measured yet: each task once.
4. Otherwise print `eval-weekly: nothing due` and exit 0.

Saturday leaves time for the result to be there when the Monday retro opens.

### Results

- Everything goes to one open issue, `Harness eval results`, with the label `harness-eval`. Each measurement adds one comment.
- The comment has one row per task: hidden tests, regressions, confirmed bugs from the blind review, cost and minutes, each next to the previous version's. Under it: the totals, the PRs merged between the two versions, the models used, and the month's spend.
- It always has the line `One run per task: only big changes show.`
- The model is a full model name in the task file, not an alias. When the models differ from the previous measurement's, the comment says so and compares nothing.
- The first measurement of each month also runs `plain`, once per task, in its own columns.

### A bad result

A measurement is bad when either is true:

- a task that passed in the previous measurement now fails a hidden test or has a regression, and does so again when it is run a second time;
- the total cost, or the total minutes, is more than 50% above the median total of the last four measurements. With fewer than two earlier ones, this is not judged.

It opens an issue, `Harness eval: worse since <version>`, with the numbers and the PRs in between. It never changes a pull request or a check.

### Deep test

The maintainer, or an agent they ask, opens an issue titled `Deep eval: #<pr>` with the label `eval-deep`. Only people with write access can add a label, so a stranger can't start one. It builds each task twice with the harness just before that PR and twice with it, in an order set by a coin flip, posts the comparison on that issue and closes it.

### Money and failures

- **Budget:** before each run, the pass adds up this calendar month's costs, blind reviews included. If a run at the average cost so far would go over the month's budget, it stops and continues next month. A run with no cost figure counts as its $30 cap. The comment or issue says that the budget stopped it.
- **Interrupted:** a usage limit, login error or crash leaves the run to the next pass. After 24 hours without a finished run, it opens one issue, `Harness eval is stuck`, with the last error, and closes it when a run finishes.
- **The VM is off:** the weekly retro says when the last result was posted, so silence shows.
- **Login:** with `ANTHROPIC_API_KEY` set, `claude -p` always uses it. Without it, runs use the signed-in plan.

### The timer

`pnpm eval:weekly --install` writes a systemd user service and an hourly timer. The service pulls `main` first, so it runs only merged code. It uses the Node binary that ran `--install`, `TMPDIR=/var/tmp`, and reads the key from `~/.config/harness-eval/env`, a file outside every repo that the eval sessions can't read. `--uninstall` removes both.

## Acceptance criteria

Tests use temp git repos and a fake `claude`, `gh` and `systemctl`, so they spend nothing. Test file: `packages/harness/test/harness-eval-weekly.test.ts`.

- **AC-1:** Given a task and an `ai-bootstrap` commit, when the `current` copy is made, then it has that commit's files listed above and none of those left out, `AGENTS.md` has the task's own five sections and the template's other ones, there is one commit, and the tree passes the task's format check. — `harness-eval-weekly.test.ts`
- **AC-2:** Given a harness version with no measurement, when a pass runs on or after Saturday, then each task has one graded `current` result that names the version and the models. Given the same version again, or a commit that changed none of the harness files, then the pass runs no session, prints `eval-weekly: nothing due` and exits 0. — `harness-eval-weekly.test.ts`
- **AC-3:** Given two measured versions, when the second finishes, then one comment on the `Harness eval results` issue has the rows, totals, PRs, models and spend listed under Results, with the right numbers. Given no such issue, it is opened first. Given different models, the comment says so and compares nothing. A pass that ends before the comment is posted posts it next time, once. — `harness-eval-weekly.test.ts`
- **AC-4:** Given a month whose costs leave no room for an average run, when a pass runs, then no session starts, the reason is posted once, and a pass in the next month continues. A run with no cost counts as its cap. — `harness-eval-weekly.test.ts`
- **AC-5:** Given an interrupted run, when the next pass starts, then it repeats only that run. Given 24 hours without a finished run, then one `Harness eval is stuck` issue is open, later passes open no second one, and it is closed after a finished run. Given a pass that is still running, a second exits 0 without a session. — `harness-eval-weekly.test.ts`
- **AC-6:** Given a task that passed before and now fails twice, or totals more than 50% above the median, then one issue names the version, the numbers and the PRs. Given a task that fails once and then passes, totals at exactly 50%, or fewer than two earlier measurements for the totals, then no issue is opened. — `harness-eval-weekly.test.ts`
- **AC-7:** Given `--install`, then the service and the hourly timer have the Node path, `TMPDIR`, the key file and the pull described above, the timer is enabled, and no key is printed or written. A second `--install` changes nothing. `--uninstall` removes both. Without systemd it prints why and exits 2. — `harness-eval-weekly.test.ts`
- **AC-8:** Given a last result, when `pnpm retro:collect` runs, then its output has the date of that result and a link to it, or `Harness eval: no result yet`. — `retro-collect.test.ts`
- **AC-9 (live procedure):** Given the setup below on the "claude" VM, when `pnpm eval:weekly --install` has run and a Saturday has passed, then `systemctl --user list-timers` shows the timer, the results issue has a comment that covers all five tasks, the Console shows the cost on the API key, and nobody ran anything by hand. — results recorded below.
- **AC-10:** Given an open issue `Deep eval: #<pr>` with the label `eval-deep`, when a pass runs, then each task has two results for the commit before that PR's merge and two for the merge, and the comparison is posted on the issue, which is closed. Given an issue without the label, an unmerged PR or a PR that changed no harness file, then no session starts, and a labelled issue says why and is closed. — `harness-eval-weekly.test.ts`
- **AC-11:** Given the first measurement of a month, then each task also has one `plain` result and the comment shows it. Given the second, then it has none. — `harness-eval-weekly.test.ts`

## Slices

| #   | ACs              | What ships                                                                                               | Est. core lines |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: one pass measures the current harness on every task and posts it next to the last one. | 400             |
| 2   | AC-4, AC-5, AC-6 | Passes that are safe to leave alone: a budget, restarts, and an issue for a bad or stuck one.            | 330             |
| 3   | AC-7, AC-8, AC-9 | The timer, and the retro line that shows when it goes quiet. From here on nobody starts anything.        | 260             |
| 4   | AC-10, AC-11     | A deep test of one pull request, and the monthly comparison with no harness.                             | 280             |

Size signs: slice 2 joins the budget, restarts and issues, because each decides whether a pass goes on or tells the maintainer. Slice 4 joins two behaviours that both add runs to a measurement.

## Open questions

- **What is the monthly budget?** → default: A.

  | Option                   | Basis              | Evidence                                                                                                                                                                                                                                 | Source                                                                                           |
  | ------------------------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
  | **A. $90 (recommended)** | practice, judgment | Max includes $100 of API credits a month, Ultra $200. Pilot harness runs cost $2.31 to $3.77, so a week of five costs about $12 to $19 before reviews. A deep test is about $45 to $75, so it fits only in a month with few weekly runs. | https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans |
  | B. $180                  | practice           | Fits Ultra's $200: every week and one deep test a month.                                                                                                                                                                                 | https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans |
  | C. No key, use the plan  | practice           | Signed in with the plan, `claude -p` draws from the same usage limit as the maintainer's own work.                                                                                                                                       | https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan   |

- **How much more cost or time counts as bad?** → default: A.

  | Option                            | Basis    | Evidence                                                                                                                                    | Source |
  | --------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. 50% in total (recommended)** | judgment | Harness runs of one pilot task ranged from $2.31 to $3.77, a 63% spread. A total over five tasks varies less, so 50% should rarely be luck. |        |
  | B. 25% in total                   | judgment | Finds smaller changes, but would probably open issues for luck alone.                                                                       |        |

- **Does each weekly run get a blind review?** → default: A.

  | Option                   | Basis    | Evidence                                                                                                                                      | Source |
  | ------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. Yes (recommended)** | judgment | All 12 pilot runs graded so far passed their hidden tests, so bugs are the likeliest quality signal. The pilot's reviews will show the price. |        |
  | B. Only in deep tests    | judgment | Cheaper, but the weekly result would say almost nothing about quality.                                                                        |        |

## Decisions

Product-owner decisions, dated.

- 2026-12-31: compare with the previous harness version, and with no harness now and then.
- 2026-12-31: weekly, one run per task, only if the harness changed. A deeper test of one feature on request.
- 2026-12-31: pay with the plan's monthly API credits.
- 2026-12-31: a bad result opens an issue and never blocks a merge.
- 2026-12-31: build it after slice 3 of `harness-eval`. This replaces that spec's "Running it in CI or on a schedule → not planned".

## Dependencies

- Brief: `docs/briefs/harness-eval-weekly.md`.
- `harness-eval` slice 3 merged (`review` and `report`), and its pilot finished.
- On the "claude" VM: `gh` signed in, and what `harness-eval` needs. Human steps, each a row in `docs/setup.md` when its slice ships:
  - claude.ai, Settings, Billing, API credits: link a Console organization. It can't be changed later without support.
  - In the Console: a workspace with a monthly spend limit, and an API key in it. Leave auto-reload off.
  - `mkdir -p -m 700 ~/.config/harness-eval && (umask 077; read -rsp 'API key: ' k && printf 'ANTHROPIC_API_KEY=%s\n' "$k" > ~/.config/harness-eval/env)`
  - `gh label create harness-eval` and `gh label create eval-deep`
  - `sudo loginctl enable-linger "$USER"`, so the timer runs with nobody signed in.
  - In a clone used for nothing else: `pnpm eval:weekly --install`

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.

- **Before the build, 2026-12-31:** a trial put the harness of `121b870` on the starting code of all five tasks as described under The `current` setup. On each, job-alerts' own `pnpm check` passed, and `pnpm slice:size`, `pnpm review:verdicts` and `pnpm handoffs` exited 0. No session ran.
