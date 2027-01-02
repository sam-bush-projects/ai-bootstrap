---
spec: docs/specs/running-app-check.md
---

# running-app-check: handoff

## Plan

Reviewed 2027-01-02 by the main session.

All automated criteria are unit tests in `describe("running-app-check")`: AC-1, AC-2, AC-3 and AC-6 in `packages/harness/test/running-app-check.test.ts`, AC-4 and AC-5 in `packages/harness/test/review-verdicts.test.ts`. AC-7 and AC-8 are live.

No step is renumbered: tests and other skills name `implement-spec` step 9 and `open-pr` step 2 by number. So the check opens `implement-spec` step 9, before the handoff update.

### Slice 1 (AC-1, AC-2, AC-3, AC-7)

Red:

1. `running-app-check.test.ts`: AC-1 to AC-3, and the light route's order (size check, app check, review). `repoPaths()` skips fences and spans with a space, so also check the paths and `pnpm` scripts inside commands.
2. `guardrails.test.ts`: a `LIMIT_PATTERNS` entry for `Failed app-check fixes before asking a human`, matching `<n> failed app-check fixes` in `implement-spec`.

Green:

3. `docs/running-the-app.md`: `## Rules` and `## Recipe`, with the sandbox notes.
4. `implement-spec`: Read first; step 9 opens with the check; step 10 repeats it after a fix that changes what the app does; Light route step 7 runs it and fixes a wrong result itself (from its step 2 if a test can prove the rule, else step 4); Stop and report if; Report.
5. `open-pr`: step 2 runs a needed check that has not run; step 8 has the line; step 11 repeats it before the new review round.
6. `.github/pull_request_template.md`: the line after `Refactor:`.
7. `AGENTS.md`: remove the padding in the Limits table (about 980 bytes), join the two test bullets in Conventions to free a line, add the Limits row, and add one sentence to the end of Subagents item 4. Nothing else there needs to shrink, in slice 2 either.

Docs: AC-7 and AC-8 rows in `docs/setup.md`, `packages/harness/AGENTS.md`.

### Slice 2 (AC-4, AC-5, AC-6, AC-8)

Red:

1. `review-verdicts.test.ts`: `section()` adds a passing `App check:` line, so every old case still tests what it did. The three failing cases that don't use `section()` (empty description, unfilled template, lines outside Commands run) gain a third expected problem. AC-4 also covers a tag in the text and a second `→`. AC-5 also covers `**App check:**` twice and the placeholders of the template and `open-pr`.
2. `running-app-check.test.ts`: AC-6.
3. `docs/specs/review-verdicts.md`: a dated note that AC-6's two lines alone no longer pass.

Green:

4. `scripts/pr-verdicts.mjs`: judge `App check:` in `verdictProblems()`, last, with at most one problem. Trap: the security part returns early on a pass. Split `ran:` at the first `→`. Keep the new placeholder rules out of the shared `PLACEHOLDER`.
5. `README.md` path A steps 5 and 7, `add-package` step 9, `docs/harness-bootstrap-prompt.md` (Layer 5, section 2, Layer 10, version), and the doc's name in the `AGENTS.md` Architecture map.

Docs: the end of `open-pr` step 8 and the Verdict check bullet in `.claude/rules/pr.md` name the third line.

Risks: leave `running-app-check.md` out of slice 2's PR, or `pnpm slice:size` counts two specs. Slice 2 needs /security-review. Open PRs go red the next time the check runs on them: say so under Risks.

## Slices

| #   | State     | Branch                         | PR   |
| --- | --------- | ------------------------------ | ---- |
| 1   | merged    | `claude/project-thread-7ak4ub` | #175 |
| 2   | in review | `claude/project-thread-d579op` |      |

## Next session

Start line: `Record AC-8 of docs/specs/running-app-check.md`, in a new session from latest main, after a port to one web app has merged and its next slice that changes a page is built.

Now: branch `claude/project-thread-d579op`, uncommitted none, last `pnpm check` passed, next action queue the slice 2 PR when every check is green. Then port both slices to the copies, record AC-7 (slice 2's own PR has the line) and AC-8, set the spec to `implemented`, move the lessons and delete this file.

Read: this file and the spec's AC-7 and AC-8.

Lessons:

- The sandbox claims were run with `bwrap --unshare-net --unshare-pid` on 2027-01-02. A server from one command refused the connection of the next (curl exit 7). One command that started the server, waited for it, used it and stopped it worked, with Chromium at phone size too. Chromium with its own sandbox failed to start; with `--no-sandbox` it worked.
- In a copy, slice 2 turns open PRs red until their descriptions have the line, so port slice 1 first.
- `section()` in `review-verdicts.test.ts` adds a passing `App check:` line; `commandsSection()` leaves it out.
