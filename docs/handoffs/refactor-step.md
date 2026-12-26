---
spec: docs/specs/refactor-step.md
---

# refactor-step: handoff

## Plan

Approved 2026-12-25 by Sam. Slice 1 ships in one PR with the spec and a dated note in `docs/specs/subagents.md`; Sam approved that it touches two specs.

### Slice 1: the `refactorer` agent in the build order

AC-1, AC-2, AC-3 (AC-8 is checked live after merge). About 290 core lines of a 400 target.

1. Tests first: new `packages/harness/test/refactor-step.test.ts`. In `agents.test.ts`, `refactorer` joins the list of agents, so every existing assertion also covers it. `guardrails.test.ts` gets a pattern for the new Limits row. No assertion is removed.
2. `packages/harness/src/agents.ts`: allow the fifth agent, with its tools and 30 turns.
3. `.claude/agents/refactorer.md`: Sonnet, medium. It lists untracked files too, because `git diff <base>` misses new files.
4. `.claude/skills/implement-spec/SKILL.md`: new step between `implementer` and `reviewer`. Later steps move down by one. Until slice 2, the session copies the slice's files to a temporary folder first and puts them back if the refactor fails.
5. `docs/models.md`, `AGENTS.md` (+309 bytes: 17,784 of 18,000 with PR 90; no net new lines, because the cap is under 200), `.claude/agents/reviewer.md` description.
6. Docs: harness plan, bootstrap prompt, a dated note in `docs/specs/subagents.md`, `packages/harness/AGENTS.md`, `docs/setup.md` (live check row), the handoff file.

The PR touches two spec files: the new spec, and the dated note in `subagents.md`. `pnpm slice:size` stops on two specs unless the human approves it.

### Slice 2: `pnpm refactor:check` and the `Refactor:` line (new thread)

AC-4 to AC-7. About 330 core lines.

1. Tests first: new `packages/harness/test/refactor-check.test.ts` on temporary git repos, and AC-7 in `refactor-step.test.ts`.
2. `scripts/refactor-check.mjs`: reuses `snapshotTree()` from `review-record.mjs` and `LOCKFILES` from `core-lines.mjs`. Protected: `*.test.*`, `*.spec.*`, any `test/` folder, `docs/specs/`, `package.json`, `pnpm-workspace.yaml`, lockfiles. `--undo` leaves staged work alone and confirms that the hash matches.
3. `package.json` script; `implement-spec` uses it in place of the temporary copy; the `Refactor:` line in the PR template and `open-pr`. A PR that did not use `implement-spec` leaves the line out.
4. `AGENTS.md` (+24 bytes) and `packages/harness/AGENTS.md`.

### Risks

- Sandboxed shell commands can't write in `.claude/`, so `--undo` can't restore a hook there. It exits 2 and names the file.
- Files that git ignores are not in the snapshot.

## Slices

| #   | State  | Branch                       | PR  |
| --- | ------ | ---------------------------- | --- |
| 1   | merged | claude/project-thread-oynpj3 | #93 |
| 2   | merged | claude/project-thread-nzkola | #95 |

## Next session

Start line: none. Slice 2 is the last one, and AC-8 is recorded in the spec. After it merges, `template-sync` ports both slices to the other repos, one thread per repo.

Lessons:

- `git diff <base>` also shows changes that only main has: use `git diff --merge-base <base>`.
- `git diff <base>` misses untracked files, and plain `git status --short` hides files inside a new folder. `snapshotTree()` includes both.
- `AGENTS.md` is a few bytes under its 18,000-byte cap and at 199 lines: trim it before you add to it.
- In a thread with several repos checked out, agents with the same name collide: the listed `implementer` was another repo's (its description says `npm run check`). Name this repo's agent file in the prompt.
