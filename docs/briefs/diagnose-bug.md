---
status: agreed # draft | agreed
agreed-date: 2027-01-01
---

# diagnose-bug: find the cause of a bug nobody can explain, then fix it once

## Goal

A bug with an unknown cause gets its real cause fixed, with a test that stops it from coming back. Today no skill says how, so an agent can patch the symptom or guess.

## Who it is for

The maintainer, and the agents working in `ai-bootstrap` and its copies.

## Success looks like

- Each fix comes with one command or test that failed before it and passes after it.
- The pull request says what the cause was and how it was confirmed.
- When the agent is stuck, it stops with a short list of what it tried. It never ships a guess.

## In

- A new skill, `diagnose-bug`, in `.claude/skills/`.
- A rule for when a bug fix needs no new spec.
- A limit of two failed fixes, in the `AGENTS.md` Limits table.

## Out

- The steps for finding a cause, when the cause is obvious: that bug is fixed directly, under the same rule about specs, with a command or test that failed before.
- Opening the running app: the running-app check, drafted separately. This skill can use it to reproduce a bug seen on screen.
- Speed problems, production monitoring, and sorting incoming issues.

## How it works

1. The maintainer reports a bug, or a check is red, and the cause is unknown or a first fix didn't work.
2. The agent finds one command that fails because of this bug, and runs it.
3. It cuts the case down to the smallest one that still fails.
4. It lists likely causes, each with a prediction, and tests them one at a time.
5. It writes a failing test, fixes the cause, and runs the test and the first command again.
6. It removes its temporary logging, runs `pnpm check`, and the `reviewer` checks the change before the push.

**When things go wrong:** if it can't reproduce the bug, or two fixes have failed, it stops and reports what it tried and what it needs. It shows no secrets from logs, and doesn't touch production.

## Decisions

Answered by the maintainer on 2027-01-01.

- The skill runs only when the cause is unknown or a first fix didn't work, because obvious bugs don't need the extra steps.
- A fix that restores behaviour an approved spec already describes needs no new spec, and the request to fix it covers the pull request. A fix that changes what was agreed still needs a spec.
- It stops and asks when it can't reproduce the bug or after two failed fixes, because more attempts mostly repeat the same mistakes.
- One session finds the cause, writes the test and fixes it, because other agents would have to learn the bug again. The separate `reviewer` still checks it.
- The skill is named `diagnose-bug`.
- When no test can reproduce the bug properly, the agent says so in the pull request instead of adding a test that proves nothing.

## Assumptions

None left.

## Specs to write

1. `diagnose-bug`.
