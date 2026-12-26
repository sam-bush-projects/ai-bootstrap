---
spec: docs/specs/usage-handoff.md
---

# usage-handoff: handoff

## Plan

Reviewed 2026-12-26 by the main session. All tests are unit tier, in `packages/harness/test/`, under `describe("usage-handoff")`.

| AC           | Test                                                   |
| ------------ | ------------------------------------------------------ |
| AC-1 to AC-4 | `usage-watch.test.ts`                                  |
| AC-5, AC-9   | `handoffs.test.ts` (new in slice 2)                    |
| AC-6         | live, after slice 1 merges                             |
| AC-7, AC-8   | `handoffs-cli.test.ts` (new in slice 3, temp git repo) |
| AC-10        | `skills.test.ts`                                       |

Slice 1, in order:

1. Tests: `usage-watch.test.ts` (new); `hooks-helpers`, `hooks-config`, `hooks-launcher` and `guardrails` tests go from six hooks to seven and get the new Limits row. Tests always set `CLAUDE_PROJECT_DIR` to a temp dir, so they never write to the real checkout.
2. `.claude/hooks/lib/usage.mjs`: project dir (`CLAUDE_PROJECT_DIR`, else from the script's place), file paths, window list, window validation. `statusline.mjs` and `usage-watch.mjs` use it. The threshold comes from `readLimit()` in `scripts/core-lines.mjs`, default 85.
3. `run.sh` before `settings.json`: an unknown hook exits 2, which on `UserPromptSubmit` blocks every prompt. With no node, `statusline` prints nothing.
4. `usage-watch` stays silent and records nothing when the input has `agent_id`: a subagent can't hand off, and would use up the session's one warning. `.claude/usage-warned.json` is a map by session id, so parallel sessions don't make each other warn again. Expired entries are dropped.
5. Docs: `AGENTS.md` (18,000 bytes and 199 lines, both at the cap, so every added line replaces one), `.claude/rules/hooks.md`, `docs/setup.md`, `packages/harness/AGENTS.md`, the spec index.

Slice 2: `handoffs.ts` accepts `spec: none`; `_template.md` gets the `Now:` line; the Sessions rule is its own bullet (context-budget AC-4 needs one bullet with all its triggers). Room in `AGENTS.md`: shorten the Limits row "Review rounds with blocking findings before asking a human" (and its key in `guardrails.test.ts`), and join the `git commit -a` bullet to the `.env.*` one. With `spec: none`, a missing Next session section and an empty `Now:` give the same single error as a missing `Now:` line. A handoff with a real spec needs no `Now:` line.

Slice 3, in order (detail added by its own session, 2026-12-26):

1. Tests: `handoffs-cli.test.ts` (new) runs the script in a temp git repo with `cleanEnv()`. `skills.test.ts`: a `usage-handoff` describe for AC-10, and `NAMES` and the two "seven skills" titles go to eight.
2. `scripts/handoffs.mjs` (built-ins only) and its `package.json` script `handoffs`. The root is `git rev-parse --show-toplevel`, so it works from a subfolder; a git error prints `handoffs: <message>` on stderr and exits 1. An open handoff is any `docs/handoffs/*.md` except `_template.md` whose spec is not `implemented` or `superseded`; slice 4 lists those as cleanup. `spec: none` prints `no slices`, also when there is no Slices table. Print `all slices merged` when none is left, and `Now: none` when Next session has no filled `Now:` line. Only a `Now:` line in Next session counts. A status can have a trailing `# comment`. A spec file that is missing leaves the handoff open.
3. The `resume` skill, with the spec's four steps, and `SKILL_NAMES`. Its cleanup step covers the `cleanup:` lines that slice 4 adds: until then none are printed.
4. `implement-spec` step 9 and `open-pr` step 4 also name the `Now:` line where they write Next session (from slice 2's review).
5. Docs: `AGENTS.md` (Commands, Skills table and count, a pointer to `resume` in an existing Sessions bullet), `packages/harness/AGENTS.md`, and `docs/specs/skills.md` AC-1 and AC-8 from seven skills to eight, with a dated decision, as `learning-loop` and `grill-me` did. `AGENTS.md` must stay under 200 lines and 18,000 bytes: join the two Architecture map bullets on PR conflicts and template sync, and two Connected tools bullets.

Slice 4, in order (detail added by its own session, 2026-12-26):

1. Tests. `handoffs-cli.test.ts` for AC-8: extend `makeRepo()`'s users with branches, a squash merge into `origin/main` and a worktree. `handoffs.test.ts` for AC-9. `skills.test.ts`, under AC-10: `resume` asks before `git worktree remove`, and gives the human the `git branch -D` command for a refused branch.
2. `scripts/merge-tree.mjs`: `mergeTools()` gets `addsNothing(base, baseTree, ref)`: true when `git merge-tree --write-tree --allow-unrelated-histories <base> <ref>` exits 0 and prints `baseTree`, the tree of `<base>`, which the caller resolves once; exit 1 (a conflict) is false; anything else fails. Without that flag one orphan branch, such as `gh-pages`, would fail the whole command.
3. `scripts/handoffs.mjs`: `cleanup:` lines after the `open:` lines, in this order: handoffs, branches, worktrees. The stale-handoff line goes at the `continue`.
   - Everything is computed before anything is printed, so an error prints only its `handoffs:` line and exits 1. A missing `origin/main` is such an error.
   - Read the branch name from the full ref, not `refname:short`, which can come back as `heads/<name>`. `%(HEAD)` marks the current branch.
   - A worktree counts when its path is under `.claude/worktrees/` of the main worktree (the first entry of `git worktree list --porcelain`), so the command also works from a linked worktree. `<path>` is the absolute path git prints. Detached worktrees are skipped, and so is the current one, because its branch is the current branch.
   - `handoffs: nothing to clean up` prints whenever no item is due, also when handoffs are open.
4. `packages/harness/src/handoffs.ts`: for a finished spec, the stale error is the only one for that file.
5. `resume` step 3 and Never: ask before a worktree is removed, remove worktrees before their branches (git refuses to delete a branch that is checked out), and report a refused branch with its `git branch -D` command for the human. Never run it.
6. Docs: `AGENTS.md` Commands line (27 bytes left), `packages/harness/AGENTS.md`, and the spec index. The Workflow step in `docs/specs/README.md` that deletes a finished handoff ships with the `session-per-slice.md` PR (#121).

Checked first: the ports of `evidence-based-recommendations` don't need its handoff. job-alerts, chin-up and travel-map have their own, Portfolio's port reads the template PRs, and git history keeps the file. Its one open follow-up moved to `docs/handoffs/grill-me.md`.

Sam's decisions of 2026-12-26 are in the spec. `docs/specs/session-per-slice.md`, which kept a finished handoff, changes in its own PR: two specs in one PR stop `pnpm slice:size`.

## Slices

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | merged    | `claude/project-thread-5xw4mb` | #111 |
| 2   | merged    | `claude/project-thread-69vea4` | #112 |
| 3   | merged    | `claude/project-thread-qdaaw5` | #113 |
| 4   | in review | `claude/project-thread-fa9n4u` |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Record AC-6 of docs/specs/usage-handoff.md`, in a new local session from latest main, after slice 4 merges. No slice is left to build.

Now: branch: `claude/project-thread-fa9n4u`; nothing uncommitted once the slice 4 PR is open; last `pnpm check` passed; next action: queue the slice 4 PR once every check is green, then a human runs AC-6.

Read: AC-6 in the spec, and its row in `docs/setup.md`. The PR that records it sets the spec to `implemented` and deletes this file.

Lessons:

- Claude Code 2.1.358 sets `CLAUDE_PROJECT_DIR` for the status line command (tested live), though its docs don't say so.
- The status line is blank until the folder is trusted.
- The reminder said "Do not commit or push unless the human asked" in slice 1. Sam had it changed on 2026-12-26 to follow `AGENTS.md` Boundaries (spec, Decisions).
- `AGENTS.md` is 17,972 bytes and 199 lines after slice 4: 28 bytes left, and no line.
- A `Now:` line starts its line and has its text on the same line. `checkHandoffs()` requires it only with `spec: none`, so `pnpm handoffs` must cope with a real-spec handoff that has none.
- `pnpm handoffs` needs `origin/main`: a clone without it gets one `handoffs:` line and exit 1. It never fetches, so run `git fetch origin main` first.
- A slice's row says `in review` in the commit that merges it, and only the next slice sets it to `merged`. So the latest built slice of a spec stays `in review`, and `pnpm handoffs` shows it that way until the next slice starts or the spec is `implemented`. On 2026-12-26 that was five of the eight open lines.
