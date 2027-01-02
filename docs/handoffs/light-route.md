---
spec: docs/specs/light-route.md
---

# light-route: handoff

## Plan

Reviewed 2027-01-02 by the main session. Tests for AC-1 to AC-6 are unit tests in `packages/harness/test/light-route.test.ts`, several `it`s per criterion; AC-7 is live.

### Slice 1 (AC-1 to AC-4)

Red:

1. `light-route.test.ts`. AC-1: small specs in a temp folder through `checkSpecSlices()`. AC-2: temp git repos (`makeRepo` in `review-verdicts.test.ts` is the model, `env: cleanEnv()`), with the cases 200 lines, 201, changed, untracked and whitespace-only sensitive files, a path the branch removed from the list (also with a later `--base`), both reasons, two specs, a missing limit, a missing list, and no `--light`. AC-3 and AC-4: read the skill's `## Light route` section, and the five agents in order under Steps.
2. `guardrails.test.ts`: a `LIMIT_PATTERNS` entry for `Core lines per slice, light route`, or its AC-6 fails on the new row.

Green:

3. `scripts/security-paths.mjs`: `patternsAt(commit, git)`, moved from `review-verdicts.mjs`, which imports it.
4. `scripts/slice-size.mjs`: `--light`. Limit and list are read only with the flag; either missing exits 2. Globs: the working tree's list, the merge base's and the merge base with `origin/main`'s. Changed paths come from `git diff --name-only --no-renames -z` without `-w`, plus untracked files, because `-w` can hide a whitespace-only change. Control characters print as `?`. Order: today's suffixes, over light limit, sensitive; ` — light route ok` only with exit 0.
5. `packages/harness/src/specs.ts`: `checkSpecSlices()` checks `Route`. It reports a missing light limit only when a slice is `light`.
6. `AGENTS.md`: the Limits row and `[--light]` in Commands. It must stay under 18000 bytes and 200 lines, so shorten Commands comments, join two Conventions bullets, and cut words in Boundaries and Dependency rules.
7. `implement-spec`: a `## Light route` section after Steps. Step 1 sends light slices there. Lines that hold only for the full route say so: the reviewed plan before starting, steps 2 to 8, and not editing tests.
8. `resume`: a handoff that says `No plan yet` may be planned for a full slice.

Docs: the handoff template, dated notes in the `subagents`, `refactor-step` and `skills` specs, `packages/harness/AGENTS.md`.

### Slice 2 (AC-5 to AC-7)

Red:

1. `light-route.test.ts`: AC-5 and AC-6.
2. `vertical-slices.test.ts` AC-1 pins the template's Slices header: add `Route`, still an exact match, with a dated note in that spec.

Green:

3. `docs/specs/_template.md`: `Route` as the last column. `docs/specs/README.md`: name the column, and add `### Light route` under Slice rules with the five conditions.
4. `write-spec`: step 7 proposes a route per slice; step 11 shows it.
5. `reviewer`: a light slice that breaks a condition is blocking. Point to the README's list, don't copy it.
6. `open-pr` step 8 and the PR template: the `Route:` line. Also allow `skipped (light route)` on the `Refactor:` line.
7. `AGENTS.md` Subagents: one sentence in the existing `docs/models.md` bullet (`agents.test.ts` checks the order of first mentions above it). Shorten Skills, Conventions and Architecture map for room.

Docs: an AC-7 row in `docs/setup.md`, and the spec index.

## Slices

| #   | State       | Branch                       | PR   |
| --- | ----------- | ---------------------------- | ---- |
| 1   | in review   | claude/project-thread-ishczx | #169 |
| 2   | not started |                              |      |

## Next session

Start line: `Build slice 2 of docs/specs/light-route.md`, in a new session from latest main.

Now: branch claude/project-thread-ishczx (PR #169), uncommitted none, last `pnpm check` passed after merging main, next action queue the PR when every check is green, then build slice 2.

Read: this file and the spec.

Lessons: no slice may be marked `light` until slice 2 is merged, because only then does the `reviewer` check conditions 3 to 5. `approval-rules.test.ts` rejects "human", "approve" and "plan" close together in `implement-spec` and the handoff template. Measure `AGENTS.md` with `wc -c -l` after each edit.
