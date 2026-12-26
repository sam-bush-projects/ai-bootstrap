---
spec: docs/specs/commit-conventions.md
---

# commit-conventions: handoff

## Plan

Reviewed 2026-12-26 by the main session.

AC → test map. All in `packages/harness/test/`, `describe("commit-conventions")`:

| AC   | Test                                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------ |
| AC-1 | `commit-subject.test.ts`: typed, scoped and breaking subjects pass, and git's own subjects                   |
| AC-2 | `commit-subject.test.ts`: each bad subject fails with a reason; titles get no exemption; 100 passes, 101 not |
| AC-3 | `commit-subject.test.ts`: the CLI's `--file`, `--title` and usage errors, with `cleanEnv()`                  |
| AC-4 | `commit-subject.test.ts`: the hook entry and `AGENTS.md`; `skills.test.ts`: `open-pr` steps 5 and 8          |
| AC-5 | `pr-title-workflow.test.ts`: triggers, job, timeout, title only through `env`                                |
| AC-6 | `pr-title-workflow.test.ts`: the ruleset file's checks and the `docs/setup.md` row                           |
| AC-7 | live procedure, after slice 2 merges and the ruleset is applied                                              |
| AC-8 | `retro-collect.test.ts`: the `follow-up` match, new fixture `follow-up.json`                                 |

Slice 1 files, in order:

1. Tests above, `packages/harness/test/fixtures/retro/follow-up.json` and its `README.md` entry. `week.json` stays as it is.
2. `scripts/commit-subject.mjs`: exports `checkSubject` and the type prefix pattern. Built-ins only. The CLI runs only when the file is the entry point (compare real paths; Node 22 has no `import.meta.main`). A message with no subject line exits 1.
3. `package.json`: the `commit-msg` entry.
4. `scripts/retro-collect.mjs`: `record` at the start or after the shared prefix, imported, not copied.
5. `open-pr` steps 5 and 8.
6. `AGENTS.md`: the format in an existing Conventions bullet and a `follow-up` clause in Learning loop. It is at 17,985 of 18,000 bytes and 199 lines, so trim elsewhere: drop the "Commands below marked _planned_" sentence and shorten a command comment. Add no line.
7. `packages/harness/AGENTS.md`: a Specs line.

Slice 2 files, in order:

1. `pr-title-workflow.test.ts`; `pr-loop.test.ts` ruleset assertion becomes exactly `check` and `pr-title`; the `setup-check` fixtures `repos__o__r__rulesets__1.json` that mirror the ruleset file get `pr-title` after `check` (not `ui-ruleset`).
2. `.github/workflows/pr-title.yml`: the four `pull_request` types and `merge_group`, `contents: read`, 5 minutes, checkout v7 with `persist-credentials: false`. The check step is skipped on `merge_group`; the job still passes.
3. `docs/github/ruleset-main.json`, `.claude/rules/pr.md`, `docs/setup.md` (re-apply row and AC-7 row), `packages/harness/AGENTS.md`.

Answers to the plan's questions:

- pr-loop AC-6 says "exactly `check`". The newer approved spec's AC-6 replaces that, so its test changes in slice 2. The text of `docs/specs/pr-loop.md` changes in a separate PR (one spec per PR). Tell the human.
- The setup row test accepts `pending` or `done`, or recording the step would turn `pnpm check` red.
- Never `PUT` the ruleset file over the live ruleset: it has no queue rule and turns the merge queue off (`docs/setup.md`). The setup row must add `pr-title` to the live rules instead.

## Slices

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | merged    | `claude/project-thread-j2qn2m` | #108 |
| 2   | in review | `claude/project-thread-wxj6xk` |      |

## Next session

No slice is left to build. Start line: `Record commit-conventions AC-7`, in a new session from latest main, after slice 2 merges and the human adds `pr-title` to the live ruleset.

Read: `docs/specs/commit-conventions.md` (AC-7) and the `pr-title` steps in `docs/setup.md`.

Then: record the result in the spec, set the spec and its index row to `implemented`, and mark both `docs/setup.md` rows done.

Lessons:

- Worktrees share one hooks directory. After `pnpm install` here, a commit in an older worktree fails until it merges main.
- `pnpm setup:check` fails on `ruleset` between the merge and the human's step: the file then asks for more than the live rules have.
- `docs/specs/pr-loop.md` still says the ruleset requires only `check`. That text changes in its own PR (one spec per PR).
