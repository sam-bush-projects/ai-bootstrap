---
spec: docs/specs/harness-eval-on-request.md
---

# harness-eval-on-request: handoff

## Plan

Not planned yet: the `planner` runs in the session that builds slice 1, after `harness-eval` slice 3 merges, because this reuses its `review` and `report`.

What the trial of 2026-12-31 did to put the harness of `121b870` on each of the five tasks:

- Start from `makeCopy(bare, dir, task, "plain")`, then write the harness files of the wanted commit over it.
- **In:** `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.github/security-paths.txt`, `.github/pull_request_template.md`, `scripts/` except `eval-*` and `harness-eval*`, `docs/` guides and examples, the `_template.md` files of specs, handoffs and briefs, and `docs/specs/README.md`.
- **Out:** every other spec, handoff, retro and brief, `docs/setup.md`, `docs/github/`, `docs/harness-*.md` and `packages/harness`.
- **`AGENTS.md`:** split at `## ` headings. Status, Commands, Architecture map and Golden slice come from the task's own `AGENTS.md` at its starting commit. Product gets the text above that file's first `## ` heading.
- **`package.json`:** add each template command that starts with `node scripts/`, except `check` and the eval's, over the task's own ones.
- Format the added files and `package.json` with the task's Prettier, whose line width differs: unformatted, the task's `pnpm check` fails.
- Put everything in the one starting commit and move `origin/main` to it: `review:verdicts` exits 2 without a committed `.github/security-paths.txt`.

## Slices

| #   | State       | Branch | PR  |
| --- | ----------- | ------ | --- |
| 1   | not started |        |     |
| 2   | not started |        |     |
| 3   | not started |        |     |
| 4   | not started |        |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 1 of docs/specs/harness-eval-on-request.md`, in a new session from latest main, after `harness-eval` slice 3 merges.

Now: branch none, uncommitted none, last `pnpm check` passed, next action wait for `harness-eval` slice 3 to merge, then run the `planner`.

Read: the spec, `docs/specs/harness-eval.md` and `docs/handoffs/harness-eval.md`.

Lessons: slice 1 is estimated at the target, so let the planner split it if its own count is higher. The VM's new terminals start on Node 22 (nvm), and its `/tmp` is small and in memory: a full `/tmp` spoiled five pilot runs. So the service needs the full Node 26 path and `TMPDIR=/var/tmp`. From the spec's review, for the planner:

- Average harness and plain runs separately, the blind review's cost included.
- Until slice 4 adds the key check, don't run `pnpm eval:requests` by hand without a key: it would use the signed-in plan.
- Look up in Claude Code's docs how to keep `ANTHROPIC_API_KEY` from the session's commands (the environment variables page has a section on the subprocess environment scrub), and that it works with the eval's sandbox flags.
- `leaked` runs repeat as in `harness-eval`, and count toward the budget. `Eval: plain` with no tested version says so, like a first `Eval: main`.
- If a run with its review averages more than $4.50, a PR test no longer fits in $90: ask the maintainer about the budget.
