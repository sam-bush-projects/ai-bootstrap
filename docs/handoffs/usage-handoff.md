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

Slice 4: `cleanup:` lines and the stale-handoff check.

Sam settled slice 4's four questions on 2026-12-26: see the spec's Decisions. What they mean for the build:

- Merged branch: `git merge-tree --write-tree origin/main <branch>` exits 0 and prints the tree of `origin/main`. `mergeTools()` in `scripts/merge-tree.mjs` has the git helper; its `conflictPaths()` returns null for any clean merge, so compare the tree too.
- `resume` step 3 removes a clean merged worktree without asking today. It must ask, and its Never section too.
- `git branch -d` refuses a squash-merged branch that has no upstream (tried in a temp repo), and `resume` never uses `-D`. Default in the spec's Open questions: report the refused branch with the command for the human.
- `docs/specs/session-per-slice.md` (Open questions, Decisions) still keeps a finished handoff. Update it in its own PR: two specs in one PR stop `pnpm slice:size`. Its AC-1 test needs its own handoff file, so that test must change before that spec is `implemented`.
- `docs/handoffs/evidence-based-recommendations.md` is stale too: its spec became `implemented` on 2026-12-26 (#117). AC-9 fails until it is deleted. Its Follow-ups are still used by the ports, so check them first.

## Slices

| #   | State       | Branch                         | PR   |
| --- | ----------- | ------------------------------ | ---- |
| 1   | merged      | `claude/project-thread-5xw4mb` | #111 |
| 2   | merged      | `claude/project-thread-69vea4` | #112 |
| 3   | merged      | `claude/project-thread-qdaaw5` | #113 |
| 4   | not started |                                |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 4 of docs/specs/usage-handoff.md`, in a new session from latest main.

Now: branch: a new one from origin/main; nothing uncommitted; last `pnpm check` passed; next action: check the Follow-ups in `docs/handoffs/evidence-based-recommendations.md` and delete that file, then write slice 4's failing tests (AC-8, AC-9).

Read: the spec, this plan, `scripts/handoffs.mjs`, `packages/harness/src/handoffs.ts` and `packages/harness/test/handoffs-cli.test.ts`.

Lessons:

- Claude Code 2.1.358 sets `CLAUDE_PROJECT_DIR` for the status line command (tested live), though its docs don't say so.
- The status line is blank until the folder is trusted.
- The reminder said "Do not commit or push unless the human asked" in slice 1. Sam had it changed on 2026-12-26 to follow `AGENTS.md` Boundaries (spec, Decisions).
- `AGENTS.md` is 17,885 bytes and 199 lines after slice 3: about 115 bytes left, but no line.
- A `Now:` line starts its line and has its text on the same line. `checkHandoffs()` requires it only with `spec: none`, so `pnpm handoffs` must cope with a real-spec handoff that has none.
- `pnpm handoffs` skips a handoff whose spec is `implemented` or `superseded`, at the `continue` in `scripts/handoffs.mjs`. Slice 4's stale-handoff `cleanup:` line goes there.
- A slice's row says `in review` in the commit that merges it, and only the next slice sets it to `merged`. So the latest built slice of a spec stays `in review`, and `pnpm handoffs` shows it that way until the next slice starts or the spec is `implemented`. On 2026-12-26 that was five of the eight open lines.
