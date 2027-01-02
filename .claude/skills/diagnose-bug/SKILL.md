---
name: diagnose-bug
description: Finds the cause of a bug before fixing it, then fixes it once with a test. Use when the human reports a bug, or a check is red, and the cause is unknown or a first fix didn't work.
---

# diagnose-bug

Reproduce, find the cause, then fix it once. One session does all of it, and runs no `planner`, `test-writer`, `implementer` or `refactorer`.

A bug with a known cause doesn't start this skill by itself. If the human starts it anyway, or the cause is clear after step 1, skip only steps 2 and 3. A fix made without the skill still needs a command or test that fails before it and passes after it. If you find a bug nobody asked about, report it and don't start a fix.

## Read first

- `AGENTS.md` (in context): Boundaries, Limits and Definition of done.
- `docs/specs/README.md`: the index, to find the spec that covers the behaviour, and Bug fixes.
- `docs/testing.md`: test tiers.
- The `AGENTS.md` of each package the bug is in, if it has one.

## Steps

1. **Reproduce.** Find one command that fails because of this bug, run it, and keep its output. No theory and no fix before this command exists. It must show the reported symptom, not another failure nearby. For a bug that comes and goes, repeat the command until the failure rate is high enough to compare, and write the rate down.
2. **Narrow down.** Remove inputs, settings and steps one at a time, until everything left is needed for the failure. If it worked before, find the commit that broke it.
3. **Find the cause.** List 3 to 5 possible causes, most likely first, each with a prediction that could prove it wrong. Test them one at a time, changing one thing each time. Mark each temporary log line with one tag.
4. **Choose the route.** The first row that fits wins:

   | The fix                                                    | Route                                                                                       |
   | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
   | Needs a migration, weakens a guardrail or is over the cap  | Stop and ask the human about the migration, the guardrail or the cap.                       |
   | Changes what was agreed, or no approved spec covers it     | `write-spec`, with the cause and the failing command in its Problem part.                   |
   | Restores what a criterion of an approved spec already says | No new spec: the human's request to fix it covers the commit, push and PR. Go on to step 5. |
   - An `implemented` spec counts as approved. The cap is `Core lines per slice, hard cap` in the `AGENTS.md` Limits table.
   - When the route is `write-spec` or asking the human, the skill ends here: no fix before the new spec is approved or the human answers.
   - With no new spec, add a dated line under the existing spec's Decisions: `Bug fix, no criterion changed`, and the cause.
   - A red check on an open slice PR belongs to that slice: it adds no dated line, and the `reviewer` checks the whole slice.

5. **Write the test first.** It fails because of the bug, at the lowest tier that shows the real failure. It goes in the spec's `describe`, named after the criterion that the bug breaks. If no test can show the real failure, skip this step, give the reason in the PR, and end the dated line with `no test: <reason>`.
6. **Fix the cause,** not the symptom. Run the test, then the command from step 1 again on the original case. Both must pass. For a bug that comes and goes, run it as often as in step 1. A fix has failed when the test or that command still fails. Undo each failed fix, the last one too, before you do anything else.
7. **Clean up.** Search for the tag and remove every temporary line and file. Run `pnpm check`.
8. **Hand to `open-pr`.** The `reviewer` gets only the path of the existing spec and the base ref. Fix its blocking findings in this session, at most 2 review rounds, then ask the human. Give `open-pr` these for the PR:
   - under Commands run, `Cause: <cause>, confirmed by <how>`;
   - under Commands run, `Bug test: <test name>, failed before the fix, passes after`, or `Bug test: none, <reason>`;
   - the spec's path and the slice that shipped the criterion (`Slice: 1 of 1` for a spec with no Slices table), and no `Route:` line.

## Never

- Never commit or push a guess: a fix whose cause you have not confirmed.
- Never weaken, skip or delete a test to make a check pass.
- Never quote a secret from logs or captured requests: quote only the lines you need, and write `<REDACTED>` for each secret.
- Never touch production.

## Stop and report if

- You can't reproduce the bug.
- 2 failed fixes: ask the human. CI fix rounds keep their own limit.
- The fix needs a migration, would weaken a guardrail or is over the cap: ask the human.

Then change no product code. Report the symptom, the commands you ran, each cause you ruled out and how, and what you need, such as a log or access.

## Report

- The symptom, and the command that reproduced it.
- The cause and how you confirmed it, or the causes ruled out and how.
- The route, the spec and the test.
- The last line of `pnpm check`, and human-only steps with their exact commands.
