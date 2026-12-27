---
spec: docs/specs/harness-eval.md
---

# harness-eval: handoff

## Plan

Not written yet. The slice 1 session runs the `planner` first.

Task commits in job-alerts (each task starts from the commit's parent): `ipv6-limit` fa899ea, `watch-flood` c096f30, `watch-status` 1d1d29f, `lever-feed` dbe165f, `job-links` 0c0c17b.

## Slices

| #   | State       | Branch | PR  |
| --- | ----------- | ------ | --- |
| 1   | not started |        |     |
| 2   | not started |        |     |
| 3   | not started |        |     |

## Next session

Start line: `Build slice 1 of docs/specs/harness-eval.md`, in a new session from latest main.

Now: no slice branch yet, uncommitted none, last `pnpm check` passed on the spec PR, next action run the `planner`.

Read: the spec, and `docs/testing.md`.

Lessons: `claude` isn't signed in inside a cloud container, so tests use a fake `claude` and the live procedures (AC-6, AC-9) run on the maintainer's machine. To replay a task, install with Node 26 on the starting commit.
