---
spec: docs/specs/evidence-based-recommendations.md
---

# evidence-based-recommendations: handoff

## Plan

Reviewed 2026-12-26 by the main session. All tests are in `packages/harness/test/evidence.test.ts`, under `describe("evidence-based-recommendations")`, and run in `pnpm check`. AC-1 to AC-3 use fixtures in `packages/harness/test/fixtures/evidence/`; AC-4 to AC-7 read the repo's files.

Slice 1, in order:

1. Tests: `good.md` fixture (two questions: a `trend, judgment` row exactly 12 months old, a `judgment` row with no source, a `data` and a `practice` row, one escaped `\|`), edited in a temp dir per error case. Compare table headers after collapsing spaces, because Prettier pads them. `guardrails.test.ts` `LIMIT_PATTERNS` gets a `Trend source max age` entry.
2. `packages/harness/src/markdown.ts`: `cells()` splits on unescaped `|` only and unescapes `\|`; the row parsing in `tableUnder()` becomes an exported helper that takes lines. Don't change `scripts/`: it is a security-sensitive path.
3. `packages/harness/src/specs.ts`: `checkSpecEvidence()`, `LEGACY_NO_EVIDENCE` and the comment `// Trend source max age: 12 (months; AGENTS.md Limits; the checker reads it from there).`
4. Docs: `docs/evidence.md`, `docs/specs/_template.md`, `docs/specs/README.md` (Workflow step 2), `AGENTS.md`, `packages/harness/AGENTS.md`. `AGENTS.md` stays under 200 lines and 18,000 bytes: the Limits row and the Conventions line each replace a line made by joining two bullets.

Checker rules where the spec is silent:

- No Limits row: return only that error.
- A question is a column-0 `- ` bullet under Open questions. Its table is the `|` lines up to the next such bullet; a header other than Option, Basis, Evidence, Source is no table. No questions (empty, or text starting with `None`): pass, even with no `evidence-date`. Other text with no bullet is one question with no table.
- `evidence-date` must match `YYYY-MM-DD`, so the template's placeholder counts as missing.
- `<option>` in a message is the cell without `**` and `(recommended)`.
- Basis splits on commas, and each label is checked. An empty cell is the unknown basis `""`.
- A `trend` source with no link or no `YYYY-MM` gives the no-source error. Dates inside URLs and code spans don't count; with several dates the oldest counts. Age is in whole months and fails only over the limit.
- Not checked: that the bullet's `default:` matches the recommended row.

`LEGACY_NO_EVIDENCE` names every spec that exists when the check lands and fails it, those approved after 2026-12-17 included: `agent-commits`, `agent-queue`, `agent-setup`, `approval-rules`, `commit-conventions`, `conflict-autofix`, `context-budget`, `cross-pr-conflicts`, `guardrails`, `hooks`, `learning-loop`, `mcp`, `merge-main-before-push`, `pr-loop`, `pre-push-review`, `retro-collect-accuracy`, `review-verdicts`, `session-per-slice`, `setup-check`, `skills`, `slice-sizing`, `subagents`, `template-sync`, `test-pyramid`, `usage-handoff`, `vertical-slices`. `grill-me`, `model-selection`, `refactor-step` and this spec pass and stay out of it.

Slice 2 (AC-5, AC-6), text files only, in order:

1. Tests, in `evidence.test.ts`. AC-5, per file: `write-spec` (Steps and Report), `implement-spec` (Steps) and `planner` (Steps) name `docs/evidence.md` and contain `it is judgment`; the planner's Report format contains the table header, spaces collapsed. AC-6: the reviewer's Report format has a `Basis:` line under both `### Blocking` and `### Should fix`; its Steps name `docs/evidence.md`, `Trend source max age`, a missing source, and the bullet's `default:` against the `(recommended)` row, all reported under Should fix.
2. `.claude/skills/write-spec/SKILL.md`: Read first gets `docs/evidence.md`; step 4 sets `evidence-date`; step 8 writes the options table; step 11 and Report show it, with the judgment sentence.
3. `.claude/skills/implement-spec/SKILL.md` step 3: only for when it does ask the human (since `approval-rules` the main session reviews the plan).
4. `.claude/agents/planner.md`: a step, and the table under Risks and questions.
5. `.claude/agents/reviewer.md`: a step after step 9 (keep the numbers: other files cite them), and `Basis:` under each finding. Keep the exact `- None` under `### Blocking`: the `review-record` hook reads it. The default-against-recommended comparison has no criterion of its own; `docs/evidence.md` already promises it.

Slice 3 (AC-7), text files only, in order:

1. Tests, in `evidence.test.ts`. The template: Changes made has the table header `| Lesson | Measure | This week |`, spaces collapsed, and names `retro:collect`; Data has a line that compares each measure with the previous retro. The skill's Steps: one step tells the agent to name the `retro:collect` column a lesson should move and its value this week, and one step compares it with the previous retro's value.
2. `docs/retros/_template.md`: under Data, last retro's measures, their value then and now; under Changes made, the lessons table. A lesson no column covers says `no column measures this`.
3. `.claude/skills/retro/SKILL.md`: step 1 compares last retro's measures with this week's data; step 4 or 6 fills the table. Keep the step numbers: other files cite them.

`retro.test.ts` pins the lessons log to four columns and the retro template to five `##` headings, so add neither. The previous retro is the newest file in `docs/retros/`; the first one after this lands has no measures to compare, and says so.

Follow-ups, not in this spec: `grill-me` also recommends answers but AC-5 doesn't name it; `docs/examples/sliced-feature-spec.md` still has one-line defaults. A port builds its own exempt list.

## Slices

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | merged    | `claude/project-thread-q4afdd` | #115 |
| 2   | merged    | `claude/project-thread-48pa68` | #116 |
| 3   | in review | `claude/project-thread-y38ggg` |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

No slice is left, and no live procedure. Start line: `Port evidence-based-recommendations with port-template`, one session per project repo, from its `template-sync` issues.

Now: branch: `claude/project-thread-y38ggg`; nothing uncommitted once the slice 3 PR is open; last `pnpm check` passed; next action: queue the slice 3 PR once every check is green.

Read: the spec, this plan (Follow-ups) and `docs/evidence.md`.

Lessons:

- `AGENTS.md` sits at both caps (199 lines, just under 18,000 bytes): every added line replaces one.
- `AGENTS.md` has 27 bytes left after slice 1, and `model-selection` slice 3 also plans a Limits row: whichever lands second trims again.
- Prettier re-pads a whole table when one cell gets wider: keep a changed cell within the column, or the diff touches every row.
- `sectionText()` stops at the headings inside an agent's fenced report format: use `reportFormat()` in `evidence.test.ts`.
- The next retro has nothing to compare: `docs/retros/2026-W51.md` named no measures. It writes "None" and names the first ones.
