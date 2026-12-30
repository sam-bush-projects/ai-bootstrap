---
spec: docs/specs/grill-me.md
---

# grill-me: handoff

## Plan

Approved 2026-12-25 by Sam: one PR that also holds the spec and the `docs/specs/skills.md` amendment, so `pnpm slice:size` reports two specs.

- **Tests:** AC-1 in `packages/harness/test/skills.test.ts` (`describe("grill-me")`; the existing "six skills" tests become seven). AC-2 to AC-4 in the new `packages/harness/test/grill-me.test.ts`. AC-5 is live, after merge.
- **Source:** `grill-me` in `SKILL_NAMES` (`packages/harness/src/skills.ts`); `docs/briefs/_template.md` (frontmatter `status: draft`, empty `agreed-date:`; exactly the nine sections, in order); `.claude/skills/grill-me/SKILL.md`; `.claude/skills/write-spec/SKILL.md`, edited inside steps 1, 5 and 8 without renumbering.
- **Docs:** `AGENTS.md` (Skills count and row, `docs/briefs/` on the existing `docs/specs/` map line; under 200 lines and 18,000 bytes), `README.md` path A step 6, `docs/harness-bootstrap-prompt.md` (Layer 6 bullet, version 2.5), `packages/harness/AGENTS.md`, `docs/setup.md` (AC-5 row), the spec index, `docs/specs/skills.md` AC-1 and AC-8 (five to seven skills, with a dated decision).
- **Traps:** `checkSkills()` treats a backticked span with a `/` and no space or `<` as a repo path, so write `/grill-me <idea>`. `checkContextBudget()` rejects "read `AGENTS.md`"; write "`AGENTS.md` (in context)".

### Slice 2

Reviewed 2026-12-30 by the main session. AC-6, AC-7 and AC-8 are proved in `packages/harness/test/grill-me.test.ts`; AC-9 is live, after merge.

- **`write-spec` step 1** (AC-6): don't renumber the steps. With no agreed brief, it decides whether the request is a new idea, in the spec's words (**What counts as a new idea**): a fix or a change to something a spec covers, a template port and a retro lesson are not. Unclear counts as new. For a new idea: say in one line that it starts with a few questions, and run `grill-me` before creating the spec file. Only the person can skip it; then each guess becomes an open question. Remove "suggest `grill-me` once". Keep a sentence with "no agreed brief" and "work from the request" (AC-4).
- **`grill-me`** (AC-7): the description gains "when a human brings a new idea". Steps: a clear idea still gets the restatement, one short round and the final question; when `write-spec` started the interview, go back to it with the agreed brief without asking; otherwise offer `write-spec`, as today.
- **Docs** (AC-8): the `grill-me` row in `AGENTS.md`, with no net growth (25 bytes left under the cap); `README.md` first-feature step; `docs/harness-bootstrap-prompt.md`: the `grill-me` and `write-spec` bullets, and the version line as earlier changes did; `docs/setup.md` row for AC-9; the spec index: `approved (AC-5, AC-9 pending after merge)`.
- **Trap:** the tests match one sentence at a time, so keep each rule in one sentence.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | merged    | `claude/project-thread-fu9omj` | 90  |
| 2   | in review | `claude/project-thread-3hjecy` |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Record AC-5 and AC-9 of docs/specs/grill-me.md`, in a new session from latest main, after slice 2 merges. No slice is left to build.

Now: branch `claude/project-thread-3hjecy`, uncommitted files none, last `pnpm check` passed, next action: after slice 2 merges, mark it merged, run the AC-5 and AC-9 live procedures, record them, set the spec to `implemented` and delete this handoff; open follow-up: `grill-me` and the evidence table (below).

Read: AC-5 and AC-9 in the spec, and their rows in `docs/setup.md`.

Lessons: `packages/harness/test/grill-me.test.ts` checks skill text one sentence at a time, so keep each rule in one sentence.

Follow-up, no spec yet (from `evidence-based-recommendations`): `grill-me` recommends answers but doesn't use the options table of `docs/evidence.md`, and `docs/examples/sliced-feature-spec.md` still has one-line defaults.
