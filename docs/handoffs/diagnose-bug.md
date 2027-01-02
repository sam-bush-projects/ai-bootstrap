---
spec: docs/specs/diagnose-bug.md
---

# diagnose-bug: handoff

## Plan

Reviewed 2027-01-02 by the main session.

### Slice 1 (AC-1 to AC-4)

Tests, all unit:

- AC-1: `packages/harness/test/skills.test.ts`, a new `describe("diagnose-bug")` like the grill-me one. Nine skills in `NAMES`, the `good` fixture and two titles.
- AC-2 to AC-4: `packages/harness/test/diagnose-bug.test.ts` (new). Match sentences, not paragraphs. AC-4 includes the extra rules in the spec's Slices section, and that AGENTS.md stays within its size limit.
- `packages/harness/test/guardrails.test.ts`: a `LIMIT_PATTERNS` entry for `Failed bug fixes before asking a human`, right after the CI fix rounds one. It looks for `<n> failed fixes` in the skill.

Source, in order:

1. `packages/harness/src/skills.ts`: `diagnose-bug` in `SKILL_NAMES`.
2. `.claude/skills/diagnose-bug/SKILL.md`: the five required sections, eight numbered Steps in spec order. Step 4 holds the routes, first match wins. Step 8: this session fixes blocking review findings itself, at most 2 rounds.
3. `.claude/skills/write-spec/SKILL.md`: the exception in the description, the opening and step 1. Don't renumber the steps.
4. `.claude/agents/reviewer.md`: step 7 and the first Stop line. With the dated line, check the fix against the criterion it restores and accept an `implemented` spec. Without it, check the whole slice.
5. `AGENTS.md` (limits: 18000 bytes and fewer than 200 lines; it has 199):
   - `<!-- prettier-ignore -->` above the Limits table, plus the new row after `CI fix rounds`;
   - the bug-fix rule in the approved-spec bullet of Boundaries, on that one line;
   - `<!-- prettier-ignore -->` above the Skills table, cells unpadded, plus the new row;
   - the Skills intro shortened to nine skills;
   - to win lines back, merge the Sessions `Spec:` line into its first bullet, and the Connected tools intro into its first bullet.
6. `docs/specs/README.md`: a Bug fixes section after Workflow. `docs/specs/skills.md`: AC-1 and AC-8 to nine, dated note. `docs/specs/approval-rules.md`: dated note. `packages/harness/AGENTS.md`: a Specs line after the `skills.md` one.

Answer to the planner's question: a fix that no test can show ends its dated Decisions line with `no test: <reason>`, because the `reviewer` sees only the spec and the diff.

### Slice 2 (AC-5, AC-6)

- AC-5 tests go in `diagnose-bug.test.ts`.
- `.claude/skills/open-pr/SKILL.md`: steps 10 and 11 send a red check with an unknown cause to the skill (keep `2 CI fix rounds`); the `Cause:` and `Bug test:` lines in the step 8 body, for bug fixes only; step 2 says a bug fix's findings are fixed in its own session; the opening and the last Never rule count a request to fix a bug as the ask.
- `.github/pull_request_template.md`: the same two lines. `docs/models.md`: the unexplained-bug row names the skill. `docs/harness-bootstrap-prompt.md`: the Layer 6 list and the version. `packages/harness/AGENTS.md`: add `open-pr`.
- `docs/setup.md`: a pending live procedure row for AC-6, and the commands for both halves in their own section. The second half: in a temporary worktree at the PR's merge base, check out only the test file from `origin/pr/<n>`, run `pnpm install --frozen-lockfile`, then the named test with `vitest run <file> -t '<name>'`. It must fail with the reported symptom; a missing import or a skipped test doesn't count. Try the commands on a merged PR first.
- No source changes, so skip the `refactorer`.

## Slices

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | merged    | `claude/project-thread-n5u9s8` | #172 |
| 2   | in review | `claude/project-thread-nuhlfm` |      |

## Next session

Start line: `Record AC-6 of docs/specs/diagnose-bug.md`, in a new session from latest main, after the first bug with an unknown cause is fixed with a test.

Now: branch `claude/project-thread-nuhlfm`, uncommitted none, last `pnpm check` passed, next action merge the slice 2 PR; then run the AC-6 commands in `docs/setup.md` on the first such bug fix, set the spec to `implemented` and delete this file.

Read: the spec, this file, and the diagnose-bug AC-6 commands in `docs/setup.md`.

Lessons:

- `AGENTS.md` may have at most 199 lines as well as 18000 bytes, and it is at the line limit. A new line needs another one removed.
- The tests match rules sentence by sentence, so keep each rule in one sentence.
- The AC-6 commands were tried on PR 172: one of its tests failed on the base commit with its own assertion message.
