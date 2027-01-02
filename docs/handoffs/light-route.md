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

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | merged    | `claude/project-thread-ishczx` | #169 |
| 2   | in review | `claude/project-thread-rdf2wb` |      |

## Next session

Start line: `Record light-route AC-7 and close docs/specs/light-route.md`, in a new session from latest main, after the first light slice merges.

Now: branch `claude/project-thread-rdf2wb`, uncommitted none, last `pnpm check` passed, next action queue the slice 2 PR when every check is green. Then close the spec: mark slice 2 merged, record AC-7, set the spec to `implemented`, move the lessons and delete this file. Follow-up: add `Route` to the Slices columns in `docs/harness-bootstrap-prompt.md`.

Read: this file and the spec's AC-7.

Lessons:

- Once slice 2 is merged, slices may be marked `light`.
- `approval-rules.test.ts` rejects "human", "approve" and "plan" close together in `implement-spec` and the handoff template.
- `AGENTS.md` has 8 bytes left under its limit and is at 199 lines. Measure it with `wc -c -l` after each edit.
- The follow-up: a repo built from the prompt gets no `Route` column, so all its slices take the full route. That is safe, but never light. It was left out because the spec doesn't name the prompt.
