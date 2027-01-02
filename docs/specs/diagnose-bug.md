---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2027-01-01
---

# diagnose-bug: find the cause of an unexplained bug, then fix it once

## Problem

No skill says how to fix a bug whose cause nobody knows, so an agent can patch the symptom, guess again, and leave no test behind. `write-spec` also sends every fix with no approved spec to a new spec, even when the fix only restores what an approved spec already says. This is for the maintainer and the agents in this repo and its copies.

## Scope

**In:**

- A skill, `.claude/skills/diagnose-bug/SKILL.md`.
- A rule for when a bug fix needs no new spec. It covers every bug fix, also one with an obvious cause.
- A limit: 2 failed fixes, then ask a human.
- `open-pr` sends a red check with an unknown cause to the skill.

**Out:** (each item says where it goes instead)

- How a small slice of an approved spec is built → [light-route](light-route.md). A fix under this spec is not a slice, so it needs no `light` mark.
- Starting and using the running app → the running-app check, a separate draft. Once it exists, this skill can use it to reproduce a bug seen on screen.
- Speed problems, production monitoring and sorting incoming issues → not planned.
- A new hook or CI check → not planned. The `reviewer` and the existing checks read the result.

## Behaviour

### When it runs

- The human reports a bug, or a check is red, and the cause is unknown or a first fix didn't work.
- A bug with a known cause doesn't start the skill by itself. If the human starts it anyway, or the cause is clear after step 1, the agent skips steps 2 and 3. A fix made without the skill still needs a command or test that fails before it and passes after it.
- An agent that finds a bug nobody asked about reports it. It does not start a fix.

### Steps

1. **Reproduce.** Find one command that fails because of this bug, run it, and keep its output. It must show the reported symptom, not another failure nearby. For a bug that comes and goes, repeat the command until the failure rate is high enough to compare, and write the rate down. No theory and no fix before this command exists.
2. **Narrow down.** Remove inputs, settings and steps one at a time, until everything left is needed for the failure. If it worked before, find the commit that broke it.
3. **Find the cause.** List 3 to 5 possible causes, most likely first, each with a prediction that could prove it wrong. Test one at a time, changing one thing each time. Mark each temporary log line with one tag.
4. **Choose the route** (next section). When the route is `write-spec` or asking the human, the skill ends here: no fix before the new spec is approved or the human answers.
5. **Write the test first.** It fails because of the bug, at the lowest tier that shows the real failure. It goes in the spec's `describe`, named after the criterion that the bug breaks. If no test can show the real failure, skip this step and give the reason in the PR.
6. **Fix the cause,** not the symptom. Run the test, then the command from step 1 on the original case. Both must pass. For a bug that comes and goes, run it as often as in step 1.
7. **Clean up.** Search for the tag and remove every temporary line and file. Run `pnpm check`.
8. **Hand to `open-pr`.** The `reviewer` gets only the path of the existing spec and the base ref, as always.

One session does all of this. It runs no `planner`, `test-writer`, `implementer` or `refactorer`.

### Does the fix need a new spec?

The first row that fits wins.

| The fix                                                    | Route                                                                                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Needs a migration, weakens a guardrail or is over the cap  | Stop and ask the human.                                                                                                                          |
| Changes what was agreed, or no approved spec covers it     | `write-spec`. The cause and the failing command go in its Problem section.                                                                       |
| Restores what a criterion of an approved spec already says | No new spec. The human's request to fix the bug covers the commit, push and PR. The PR names that spec and the slice that shipped the criterion. |

An `implemented` spec counts as approved, and `.claude/agents/reviewer.md` says so: today it stops on any spec that is not `approved`. A fix with no new spec adds a dated line to the existing spec's Decisions: `Bug fix, no criterion changed`, and the cause. For a diff with that line, the `reviewer` checks the fix against the criterion it restores, not against a whole slice.

A red check on an open slice PR is different: its fix belongs to that slice. It adds no dated line, and the `reviewer` checks the whole slice as usual.

For a spec with no Slices table, the PR says `Slice: 1 of 1`. A fix made with no new spec leaves out the `Route:` line that `light-route` adds.

### When it stops and asks

- It can't reproduce the bug.
- The fix needs a migration, weakens a guardrail or is over the cap.
- Two fixes have failed. A fix has failed when the test or the first command still fails with it. Each failed fix is undone before the next.

It reports the symptom, the commands it ran, each cause it ruled out and how, and what it needs, such as a log or access. It changes no product code. CI fix rounds keep their own limit of 2.

### In the PR

Two lines under Commands run:

- `Cause: <cause>, confirmed by <how>`
- `Bug test: <test name>, failed before the fix, passes after`, or `Bug test: none, <reason>` (see Open questions)

### Safety

Output from logs and captured requests can hold secrets. The skill quotes only the lines it needs and replaces each secret with `<REDACTED>`. It never touches production.

## Acceptance criteria

Test file for AC-2 to AC-5: `packages/harness/test/diagnose-bug.test.ts`.

- **AC-1:** Given `.claude/skills/` and `AGENTS.md`, when `checkSkills()` runs, then it returns no errors with `diagnose-bug` in `SKILL_NAMES`, a skills directory without it returns `diagnose-bug: missing skill directory in <dir>`, and the `AGENTS.md` Skills table has a `diagnose-bug` row. — `packages/harness/test/skills.test.ts`
- **AC-2:** Given the skill, when the test reads it, then its Steps have the eight steps above in order, and say that no fix starts before a command reproduces the bug, that a known cause skips only steps 2 and 3, that causes are tested one at a time, that the test is written before the fix, and that the first command runs again after it. — `diagnose-bug.test.ts`
- **AC-3:** Given the skill and the `AGENTS.md` Limits table, then the skill stops and asks when it can't reproduce the bug, after 2 failed fixes, and when the fix needs a migration, weakens a guardrail or is over the cap; it undoes each failed fix and reports the ruled-out causes; the Limits row `Failed bug fixes before asking a human` says 2 and names the skill's file; and the skill's Never section forbids shipping a guess, weakening a test, showing secrets and touching production. — `diagnose-bug.test.ts`
- **AC-4:** Given the skill, `write-spec`, the `reviewer`, `docs/specs/README.md` and `AGENTS.md`, then all but the `reviewer` say that a fix which restores a criterion of an approved spec needs no new spec; the skill and `write-spec` send a fix that changes what was agreed, or that no approved spec covers, to `write-spec`; the skill adds the dated `Bug fix, no criterion changed` line; the `reviewer` accepts an `implemented` spec for a bug fix; `AGENTS.md` still says that other work with no approved spec needs the human's ask, and stays within its size limit. — `diagnose-bug.test.ts`
- **AC-5:** Given `open-pr`, the PR template, `docs/models.md` and `docs/harness-bootstrap-prompt.md`, then `open-pr` sends a red check with an unknown cause to `diagnose-bug` and keeps its 2 CI fix rounds, `open-pr` and the PR template have the `Cause:` and `Bug test:` lines for bug fixes, the unexplained-bug row in `docs/models.md` names the skill, and the bootstrap prompt's skill list has it. — `diagnose-bug.test.ts`
- **AC-6 (live procedure):** Given the first bug with an unknown cause that is fixed with a test after both slices merge, when a human runs `gh api repos/{owner}/{repo}/pulls/<n> --jq .body | grep -E 'Cause:|Bug test:'`, then it shows both lines. When the named test runs on the PR's base commit with only the test file added, it fails. — results recorded below after merge.

## Slices

| #   | ACs                    | What ships                                                                                                  | Est. core lines |
| --- | ---------------------- | ----------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: a human reports a bug, and the skill takes it from reproducing to a fix ready for its PR. | 380             |
| 2   | AC-5, AC-6             | A red check with an unknown cause starts the skill, and the PR shows the cause and the test.                | 120             |

Slice 1 changes more than four files outside tests, but all except `skills.ts` are instructions, and the skill and the no-new-spec rule contradict `AGENTS.md` if they ship apart.

Slice 1 also tests these approved rules, under AC-4: the two ways the `reviewer` treats a bug fix (one with the dated line, and a red check on an open slice PR), and the rule in `docs/specs/README.md` that a fix made without the skill needs a command or test that fails before it. The size cap is an estimate when the route is chosen; `pnpm slice:size` checks it again before the PR. Slice 2 adds AC-6 to the pending live procedures in `docs/setup.md`.

## Open questions

- **The skill's name.** → default: A.

  | Option                              | Basis    | Evidence                                                                                  | Source |
  | ----------------------------------- | -------- | ----------------------------------------------------------------------------------------- | ------ |
  | **A. `diagnose-bug` (recommended)** | judgment | Says that finding the cause comes first, and has the verb-and-thing form of `write-spec`. |        |
  | B. `fix-bug`                        | judgment | Shorter, but suggests every bug fix needs it, also the obvious ones.                      |        |

- **What happens when no test can show the real bug?** → default: A.

  | Option                                                                    | Basis    | Evidence                                                                                                   | Source |
  | ------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------- | ------ |
  | **A. Ship the fix, and say in the PR why there is no test (recommended)** | judgment | The command from step 1 still shows it fixed. A test that misses the real failure gives false confidence.  |        |
  | B. Stop and ask the human each time                                       | judgment | Nothing ships without a test unnoticed, but some fixes, such as one in a workflow file, would always wait. |        |

## Decisions

Product-owner decisions, dated.

- 2027-01-01: Sam answered the four interview questions with "Yes all":
  - the skill runs only when the cause is unknown or a first fix didn't work, red CI checks included;
  - a fix that restores what an approved spec describes needs no new spec, and the request to fix it covers the PR; a fix that changes what was agreed still needs a spec;
  - it stops and asks when it can't reproduce the bug or after two failed fixes, and never ships a guess;
  - one session finds the cause, writes the test and fixes it, and the separate `reviewer` checks it before the push.
- 2027-01-01: Sam approved the spec on a decision card, with both open questions at their defaults: the skill is named `diagnose-bug`, and a fix that no test can show ships with the reason in the PR.
- 2027-01-01: After the review, Sam approved four additions on a second card:
  - a fix that needs a migration, weakens a guardrail or is over the cap always stops and asks, even if it only restores agreed behaviour;
  - the `reviewer` accepts a bug fix against an `implemented` spec;
  - a bug with a known cause still needs a command that fails before the fix and passes after it;
  - slice 1's PR may touch `diagnose-bug`, `skills` and `approval-rules`, although `pnpm slice:size` exits 1 for more than one spec.
- 2027-01-01: Agent addition, no criterion changed: when no test can show the bug, the dated Decisions line also ends with `no test: <reason>`. The `reviewer` sees only the spec and the diff, so it can't read the reason in the PR.

## Dependencies

- The brief: [docs/briefs/diagnose-bug.md](../briefs/diagnose-bug.md). Sam agreed to it by approving this spec.
- `skills`, `approval-rules`, `open-pr` in `pr-loop`, and `model-selection` (all merged). Building this amends `skills` AC-1 and AC-8 from eight skills to nine, and `approval-rules` gets a dated note. So slice 1 touches three specs, and `pnpm slice:size` exits 1 for it.
- `light-route` changes some of the same files (`write-spec`, `open-pr`, `AGENTS.md`). Neither needs the other. The second to merge merges main first.
- `AGENTS.md` has 24 bytes left under its size limit, so slice 1 shortens other text to make room.
- The steps are adapted from Matt Pocock's [diagnosing-bugs](https://github.com/mattpocock/skills/blob/main/skills/engineering/diagnosing-bugs/SKILL.md) and Addy Osmani's [debugging-and-error-recovery](https://github.com/addyosmani/agent-skills/blob/main/skills/debugging-and-error-recovery/SKILL.md) skills, both MIT.
- No human setup steps.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
