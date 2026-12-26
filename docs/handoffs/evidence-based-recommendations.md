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

Slice 2 (AC-5, AC-6): `write-spec` steps 4, 8, 11 and Report; `implement-spec` step 3, for when it does ask the human (since `approval-rules` the main session reviews the plan); `planner` report; `reviewer` Steps and Report. Keep the exact `- None` under `### Blocking`: the `review-record` hook reads it.

Slice 3 (AC-7): `retro` Steps and `docs/retros/_template.md`. Tests pin the lessons log to four columns and the retro template to five `##` headings, so add neither. Allow "no column measures this".

Follow-ups, not in this spec: `grill-me` also recommends answers but AC-5 doesn't name it; `docs/examples/sliced-feature-spec.md` still has one-line defaults. A port builds its own exempt list.

## Slices

| #   | State       | Branch                         | PR  |
| --- | ----------- | ------------------------------ | --- |
| 1   | in review   | `claude/project-thread-q4afdd` |     |
| 2   | not started |                                |     |
| 3   | not started |                                |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 2 of docs/specs/evidence-based-recommendations.md`, in a new session from latest main.

Now: branch: a new one from origin/main once slice 1 is merged; nothing uncommitted; last `pnpm check` passed; next action: set slice 1's row to merged, then write slice 2's failing tests (AC-5, AC-6).

Read: the spec, this plan, `docs/evidence.md` and `packages/harness/test/evidence.test.ts`.

Lessons:

- `AGENTS.md` sits at both caps (199 lines, just under 18,000 bytes): every added line replaces one.
- `AGENTS.md` has 27 bytes left after slice 1, and `model-selection` slice 3 also plans a Limits row: whichever lands second trims again.
- Prettier re-pads a whole table when one cell gets wider: keep a changed cell within the column, or the diff touches every row.
