---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2027-01-01
---

# running-app-check: run the app and show that the change works, before the PR

## Problem

Tests can pass while the app is wrong. In one week of 61 PRs in `chin-up`, the maintainer found 4 problems by opening the game on a phone, with every test green. Nothing in the harness tells an agent to start the app and look, and no PR says whether anyone did.

## Scope

**In:**

- A step in `implement-spec`, before the review: run the app, use the changed part, compare it with the spec.
- `docs/running-the-app.md`: the rules of the step, and this repo's recipe for running its app.
- An `App check:` line in the PR description, which the `review-verdicts` check requires.

**Out:** (each item says where it goes instead)

- Rules that a test can prove → still a test, at the lowest tier in `docs/testing.md`.
- Real phones, live sites, production and home machines → the maintainer, as a row in `docs/setup.md`.
- Running the app in CI → `pnpm test:e2e`.
- Proving that the line is true → not planned (see Open questions).
- Which slices skip other steps → `light-route`. How an unexplained bug is found → the bug-fixing skill, a separate draft.
- The copies → one port per repo through `template-sync`, each with its own recipe.

## Behaviour

### When it runs

Once per slice, after the `refactorer` and before the `reviewer`, so that the reviewer reads the final code. The main session does it. A later fix that changes what the app does repeats it before the push. Work that does not go through `implement-spec`, such as a small port or a retro fix, gets the same step in `open-pr`, before its review.

It is needed when the slice changes what a person or another program sees when the app runs. It is not needed for docs, tests, comments or a refactor that keeps behaviour.

### What counts as running

Always a local copy, with made-up data and no real accounts:

| Kind            | What the agent does                                                                           | Repos today                                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Web app         | Opens the changed page in a browser at phone size and uses it.                                | chin-up, travel-map, outfit-picker, food-truck-app, and the pages of job-alerts, Portfolio, car-negotiator and get-me-a-person |
| Server or email | Sends a real request to the local server. Outside services, email and AI included, are faked. | job-alerts, Portfolio, car-negotiator, get-me-a-person, food-truck-app                                                         |
| Phone app       | Runs the server as above and builds the app bundle. The maintainer checks the app on a phone. | anime-notify                                                                                                                   |
| No app to open  | Runs the changed command, script or hook the way its user does, in a temp repo if it writes.  | ai-bootstrap, infrastructure                                                                                                   |

In `infrastructure` it never runs anything that reaches a home machine. Such a change is `not run`.

### What the agent does

1. Reads the recipe in `docs/running-the-app.md` and starts the app.
2. Uses the changed part as a person would: the main path, and one path that goes wrong.
3. Compares what it sees with the slice's criteria.
4. Stops everything it started, and leaves no new file in the repo.
5. Writes the `App check:` line. For a visual change it also shows a screenshot in the project thread, or gives the file's path in a local session. Screenshots are never committed.

- **The result is wrong:** it goes back to the `implementer`. If a test can prove the rule, the `test-writer` adds that test first. After 2 fixes that still fail, the session stops and asks the human. This cap is a new row in the `AGENTS.md` Limits table.
- **It can't run** (no browser, or only a phone shows it): the line says `not run` and why, and `docs/setup.md` gets a row with what the maintainer should check. This does not stop the PR.
- **Only part of it can be checked:** the line says `ran`, and the PR's Risks name what only a real phone can show: the address bar, notices, rotation lock, another app's browser.

### The line in the PR

Exactly one, under **Commands run**, in one of these forms:

```markdown
- App check: ran: added a deck at phone size → it is first in the list and still there after a reload
- App check: not run: push messages need a real phone; row added to docs/setup.md
- App check: not needed: only docs changed
```

`pnpm review:verdicts --check` fails when the line is missing, repeated, has another word, has no reason, still has a placeholder, or says `ran` without `→` and what was seen. So the `review-verdicts` check is red and `pnpm pr:queue` refuses the PR. Editing the description fixes it. Drafts, forks and Dependabot PRs are skipped, as now.

When slice 2 merges, a PR that is already open needs the line the next time the check runs on it.

### `docs/running-the-app.md`

Two parts:

- **Rules:** the steps above, which a copy keeps.
- **Recipe:** for each app, how to start it, the address, how to get made-up data, how to open it at phone size and how to stop it. A copy replaces this part. The template's recipe covers its scripts and hooks.

It also says how to do this in the sandbox: on Linux each sandboxed command has its own `localhost`, so one command starts the server, checks it and stops it. Chromium needs `--no-sandbox` there.

## Acceptance criteria

Test files: `packages/harness/test/running-app-check.test.ts` for the texts, `packages/harness/test/review-verdicts.test.ts` for the script.

- **AC-1:** Given `docs/running-the-app.md`, when the test reads it, then it has a Rules and a Recipe section; Rules name the four kinds, local copies, made-up data, stopping what was started and never committing a screenshot; and every path and `pnpm` script the Recipe names exists. — `running-app-check.test.ts`
- **AC-2:** Given `implement-spec`, when the test reads it, then the app check comes after the `refactorer` and before the `reviewer`, is done by the main session, sends a wrong result back to the `implementer`, stops for the human after 2 failed fixes, and adds a `docs/setup.md` row when the app can't be run. — `running-app-check.test.ts`
- **AC-3:** Given the PR template and `open-pr`, when the test reads them, then both have one `- App check:` line under Commands run, and `open-pr` runs the check before its review when the change needs it and it has not run yet, and repeats it when a fix changes what the app does. — `running-app-check.test.ts`
- **AC-4:** Given `PR_BODY` with both verdict lines passing, when `pnpm review:verdicts --check` runs, then `App check: ran: <did> → <saw>`, `not run: <reason>` and `not needed: <reason>` each exit 0. — `review-verdicts.test.ts`
- **AC-5:** Given the same, when the `App check:` line is missing, repeated, unfilled, has no reason, has another word, or says `ran` with nothing after or before the `→`, then it exits 1 with one `review-verdicts:` line that names `App check:`. — `review-verdicts.test.ts`
- **AC-6:** Given the README's copy steps, `add-package` and `docs/harness-bootstrap-prompt.md`, when the test reads them, then the first two say to write the Recipe for a new app, and the third describes the step. `AGENTS.md` names `docs/running-the-app.md` and stays within its size limit. — `running-app-check.test.ts`
- **AC-7 (live procedure):** Given slice 1 is merged, when the next slice that changes a script or hook here is built and `gh api repos/{owner}/{repo}/pulls/<n> --jq .body | grep 'App check:'` runs, then it prints one line starting `- App check: ran:` that matches what the session did. — results recorded below after merge.
- **AC-8 (live procedure):** Given the port to one web app, when its next slice that changes a page is built, then the same command in that repo prints a `ran:` line and the project thread has a screenshot at phone size. Record any problem the check found that the tests missed. — results recorded below after merge.

## Slices

| #   | ACs                    | What ships                                                                                                                                                                                     | Est. core lines |
| --- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-7 | Walking skeleton: the rules and recipe, the step in `implement-spec` and `open-pr`, and the `App check:` line in the PR.                                                                       | 260             |
| 2   | AC-4, AC-5, AC-6, AC-8 | A PR without the line is red and can't be queued by an agent. New copies and packages are told to add a recipe, in the same slice because the red check is what makes a missing recipe matter. | 250             |

Slice 1 is useful alone: the step runs and the PR shows it, but nothing notices a missing line. Slice 2 changes `scripts/`, so it needs a security review.

## Open questions

- **Who runs the app?** → default: A.

  | Option                                                   | Basis    | Evidence                                                                                                                                                                            | Source |
  | -------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. The main session, before the review (recommended)** | judgment | It did not write the code on the full route, it can post the screenshot, and it costs no extra agent start. On the light route it checks its own code; the reviewer still reads it. |        |
  | B. A sixth agent that only runs the app                  | judgment | Fresh eyes every time, but one more agent start per slice, and it can't post to the thread.                                                                                         |        |
  | C. The `implementer`, before it finishes                 | judgment | Cheapest. But the agent that wrote the code judges its own work.                                                                                                                    |        |

- **Where does the recipe live?** → default: A.

  | Option                                                    | Basis    | Evidence                                                                                                                                                                                             | Source                                    |
  | --------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
  | **A. `docs/running-the-app.md` (recommended)**            | judgment | One file that the tests can check and any agent can read, also where skills don't load. It adds no skill to keep.                                                                                    |                                           |
  | B. Claude Code's own `/verify`, with the recipe it writes | practice | Built for this: it runs the app and records what worked in `.claude/skills/verify/`. But it doesn't know these rules, such as `not run` and made-up data, and our skill tests would reject its file. | https://code.claude.com/docs/en/skills.md |

- **How much does the red check prove?** → default: A.

  | Option                                                                         | Basis          | Evidence                                                                                                                                                                              | Source                             |
  | ------------------------------------------------------------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
  | **A. That the line is there and filled in, not that it is true (recommended)** | data, judgment | The two review lines work the same way. The reason after `not needed` is there for the maintainer to read.                                                                            | `docs/specs/review-verdicts.md:34` |
  | B. Also refuse `not needed` when a listed app path changed                     | judgment       | Catches a wrong `not needed`. But each repo then keeps a second list of paths, and a refactor that keeps behaviour would need an exception. Worth adding if a retro finds wrong ones. |                                    |

- **Do the light route and the bug-fixing skill use this step?** → default: A.

  | Option                    | Basis    | Evidence                                                                                                                                                                                                    | Source |
  | ------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
  | **A. Yes (recommended)**  | judgment | On the light route it runs after the size check and before the review, and the draft of that spec already keeps it. For a bug, the agent runs the app to show it before the fix, and again to show it gone. |        |
  | B. Only on the full route | judgment | Saves a little on small changes. But a small change can break a page too.                                                                                                                                   |        |

## Decisions

Product-owner decisions, dated. The first six come from the brief.

- 2027-01-01: Run it only when a slice changes what the running app does, to keep the cost down elsewhere.
- 2027-01-01: What counts as running depends on the kind of repo, always on a local copy with made-up data.
- 2027-01-01: Evidence is one `App check:` line in the PR (one line in the source, one or two as GitHub shows it), plus a screenshot in the thread when the change is visual.
- 2027-01-01: When the app can't be run, say why and go on, because some things can only be checked on a phone.
- 2027-01-01: A missing line turns `review-verdicts` red, because optional steps get forgotten.
- 2027-01-01: The maintainer agreed to the brief.
- 2027-01-01: The maintainer approved this spec, with every open question at its default.
- 2027-01-01: Ports, retro fixes and work the maintainer asks for directly also run the app when they change what it does, because the red check covers their PRs too.

## Dependencies

- The brief: [docs/briefs/running-app-check.md](../briefs/running-app-check.md).
- `review-verdicts`, `refactor-step`, `skills` and `agent-queue` (all merged).
- Slice 2 changes `review-verdicts` AC-6: a description with only the two review lines no longer passes. Its `test-writer` adds the `App check:` line to the passing descriptions in `review-verdicts.test.ts` and adds a dated note to that spec. No test gets weaker.
- `light-route` changes the same steps of `implement-spec` and the same part of the PR template. Whichever merges second merges main and adds the app check to the light route's steps.
- `AGENTS.md` has 24 bytes left under its size limit, so slice 1 shortens other text there to make room for the Limits row and the new step in Subagents, and slice 2 for the doc's name.
- The case for the step: `chin-up`, `docs/retros/2026-W52.md` (4 problems found on a phone), and Claude Code's guide, which asks for evidence such as a command's output or a screenshot (https://code.claude.com/docs/en/best-practices).
- No human setup steps.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
