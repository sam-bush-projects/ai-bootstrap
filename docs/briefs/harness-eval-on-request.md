---
status: draft # draft | agreed
agreed-date:
---

# harness-eval-on-request: measure the current harness when the maintainer says so

## Goal

Know whether changes to the harness make the agent better, worse, slower or more expensive. The maintainer says when to test, and does nothing else.

## Who it is for

The maintainer of `ai-bootstrap`.

## Success looks like

- "Test the harness" in a project thread is enough. No commands on the VM.
- Nothing is tested, and nothing is spent, unless the maintainer asked for that test.
- The result appears on GitHub, next to the previous version's.
- The maintainer's normal usage limit is not touched.

## In

- A test of the current `ai-bootstrap` harness, compared with the last tested version.
- A test of one pull request: the harness just before it and with it.
- A test with no harness, as an occasional check.

## Out

- Tests on a schedule, or after a merge.
- Blocking a merge on a result.
- Harder tasks. They need the pilot's report first.
- Running it in the other repos.

## How it works

The maintainer asks in a thread, and the agent there opens a request issue on GitHub. The "claude" VM looks for requests every few minutes, which costs nothing. It runs the one it finds, waits out a usage limit, stops at a monthly budget, posts the result on the issue and closes it. Closing the issue by hand stops the test.

## Decisions

Answered by the maintainer on 2026-12-31.

- Tests run only when the maintainer says so, not on a schedule. This replaced an earlier answer, weekly.
- Compare the new harness with the previous version, because that shows what the changes did. "No harness" is an occasional check.
- Pay with the plan's monthly API credits, through an API key.
- A bad result is reported and never blocks a merge, because a few runs can be unlucky.
- Build it after the pilot's blind review and report (`harness-eval` slice 3).

## Assumptions

Not confirmed by the person.

- The plan is Max or Ultra, which have the monthly credits.

## Specs to write

1. `harness-eval-on-request`.
