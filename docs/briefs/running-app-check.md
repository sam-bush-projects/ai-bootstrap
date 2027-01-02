---
status: agreed # draft | agreed
agreed-date: 2027-01-01
---

# running-app-check: run the app and show that the change works, before the PR

## Goal

Find what passing tests miss. Before a PR opens, the agent starts the app, uses the changed part as a person would, and writes in the PR what it did and saw.

## Who it is for

The maintainer, in `ai-bootstrap` and every repo copied from it.

## Success looks like

- Every PR says how the running app was checked, or why it was not.
- The maintainer finds fewer problems by trying the app. In `chin-up`, they found 4 on a phone in one week of 61 PRs, with every test green (its `docs/retros/2026-W52.md`).

## In

- A step in the build, before the PR opens, for each slice that changes what the running app does.
- A fixed line in the PR description, checked by `review-verdicts`.
- How each kind of repo runs its app.

## Out

- Replacing tests. A rule that a test can prove still gets a test.
- Real phones, live sites, production and home machines.
- The lighter path for small changes and the bug-fixing skill. Each has its own spec.

## How it works

1. The slice is built and its tests pass.
2. The agent runs a local copy with made-up data:
   - **Web app:** opens the page in a browser at phone size.
   - **Server or email app:** sends a real request to the local server, with outside services faked.
   - **Phone app (`anime-notify`):** runs the server and builds the app bundle. The maintainer checks the phone.
   - **No app (`ai-bootstrap`, `infrastructure`):** runs the changed command, never against a home machine.
3. It writes one or two lines in the PR: what it did and what it saw. A visual change also gets a screenshot in the project thread.

- **Wrong result:** it is fixed before the PR, like a failing test.
- **Can't run:** the PR says "not run" and why, and the check becomes a row in `docs/setup.md`. Work goes on.
- **Not needed:** the PR says so and why, for example docs only.
- **Limit:** a browser at phone size does not show a real phone's address bar, notices or rotation lock. The PR names what only a phone can show.

## Decisions

Answered by the maintainer on 2027-01-01.

- Run it only when a slice changes what the running app does, to keep the cost down elsewhere.
- What counts as running depends on the kind of repo, always on a local copy.
- Evidence is one or two lines in the PR, plus a screenshot in the thread when the change is visual.
- When the app can't be run, say why and go on, because some things can only be checked on a phone.
- A missing line turns `review-verdicts` red, because optional steps get forgotten.

## Assumptions

Not confirmed by the person.

- The main session does the check, after the code is cleaned up and before the review. No new agent.
- The red check proves that the line is there, not that it is true. The reviewer's verdict line has the same limit.
- The lighter path keeps this step. The bug-fixing skill uses it to show the bug before the fix and gone after it.

## Specs to write

1. `running-app-check`.
