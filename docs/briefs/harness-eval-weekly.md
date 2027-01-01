---
status: draft # draft | agreed
agreed-date:
---

# harness-eval-weekly: measure each new harness version without anyone running it

## Goal

Know whether changes to the harness make the agent better, worse, slower or more expensive, without the maintainer starting anything by hand.

## Who it is for

The maintainer of `ai-bootstrap`.

## Success looks like

- A new result appears on GitHub every week in which the harness changed.
- A clear change for the worse opens an issue.
- The maintainer's normal usage limit is not touched.

## In

- A timer on the "claude" VM that runs the eval tasks with the current `ai-bootstrap` harness.
- A comparison with the previous harness version, and now and then with no harness.
- A deeper test of one pull request, when the maintainer asks for it.

## Out

- Blocking a merge on a result.
- Harder tasks. They need the pilot's report first.
- Running it in the other repos.

## How it works

Once a week the VM fetches `main`. If the harness changed, it builds each task once with the new harness, grades it and posts the numbers next to the previous version's. It waits out a usage limit, stops at a monthly budget, and opens an issue when it is stuck or when a result is clearly worse.

## Decisions

Answered by the maintainer on 2026-12-31.

- Compare the new harness with the previous version, because that shows what the changes did. "No harness" is an occasional check.
- Run weekly, once per task, only if the harness changed. Testing every merge would cost too much.
- Pay with the plan's monthly API credits, through an API key.
- A bad result opens an issue and never blocks a merge, because a few runs can be unlucky.
- Build it after the pilot's blind review and report (`harness-eval` slice 3). It replaces that spec's "on a schedule → not planned".

## Assumptions

Not confirmed by the person.

- The plan is Max or Ultra, which have the monthly credits.

## Specs to write

1. `harness-eval-weekly`.
