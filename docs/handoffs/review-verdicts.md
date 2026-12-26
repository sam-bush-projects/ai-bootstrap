---
spec: docs/specs/review-verdicts.md
---

# review-verdicts: handoff

## Plan

Slices 1 and 2: approved 2026-12-25 by Sam. Slice 3: written and reviewed 2026-12-25 by the building session. Sam's standing rule for this project: approve specs only, never build plans.

## Plan: slice 1

### Order

1. **Spec PR first:** the spec, its index row and `docs/handoffs/review-verdicts.md` with this plan. With them inside the slice, the PR would go over the 600-line cap.
2. **Slice PR**, about 430 to 480 core lines (target 400, cap 600). Reason to keep it whole: the script does nothing until `open-pr` calls it, and the other edits are a few lines each.

### What gets built

- `.github/security-paths.txt`: the six groups from the spec, all active.
- `scripts/security-paths.mjs`: reads the list and matches paths. The only place that knows the matching rules; slice 2 reuses it.
- `scripts/review-verdicts.mjs`, run as `pnpm review:verdicts [--base <ref>]`: the diff from the merge base to `HEAD`, with the patterns of base and branch joined.
- `open-pr` steps 7 and 11: after merging main and before the push, run the command, then /security-review when required. HIGH and MEDIUM findings stop the push; only the human accepts one. After a later fix, it runs again only if a sensitive path changed since the last security-reviewed commit.
- PR template and `open-pr` body: a `Security review:` line.
- `reviewer`: a missing rate limit on a public, email-sending or sign-in route is blocking, and so is a per-IP limit on single IPv6 addresses.
- `add-package`, `README.md`, `AGENTS.md`, `.claude/rules/pr.md`, `packages/harness/AGENTS.md`, `docs/setup.md`: point at the list or the step.

### Tests

All in `packages/harness/test/review-verdicts.test.ts`, written first.

| AC   | Proof                                                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| AC-1 | Temp git repo: listed path, rename out of a listed path, other files, Markdown and tests                                                   |
| AC-2 | Temp git repo: a removed pattern still counts; missing list, comments only and unknown base exit 2                                         |
| AC-3 | The repo's own list against the spec's sample paths, plus the two added below                                                              |
| AC-4 | Reads the skills, template, reviewer and README                                                                                            |
| AC-5 | Live, after merge: a scratch branch with an unsafe workflow. The agent starts at `open-pr` step 7, so the `reviewer` doesn't stop it first |

### Builder notes

- Node's `matchesGlob` doesn't match names that start with a dot under `**`: `app/api/.well-known/route.ts` misses `**/api/**` (checked on Node 22.24). Handle it in `scripts/security-paths.mjs`.
- `checkSkills()` reads backticked text with a slash as a file path. Write /security-review and origin/HEAD without backticks in `SKILL.md` files.
- Don't renumber `open-pr` steps: tests and docs name 7, 11 and 13.
- A list missing on the base is fine (this slice's own PR); missing or empty on `HEAD` exits 2.

### Not proven until AC-5

That an agent can start /security-review itself, in a local session and in a project thread.

## Plan: slice 2

Approved 2026-12-25 by Sam, with the package files on the sensitive list, the reversed `pr:queue` test and the two-spec exception below.

### Decided with the plan

- `**/package.json`, `**/.npmrc` and `pnpm-workspace.yaml` join `.github/security-paths.txt`: they decide which install scripts and commands run, some of them outside the sandbox. The lockfile stays off.
- AC-9 reverses the `agent-queue` rule "an older failure blocks". The `an older failure` case in `pr-queue.test.ts` moves from refuse to queue, and `agent-queue.md` gets a dated note. The PR then touches two specs, so `pnpm slice:size` exits 1: Sam approved that.

### Files, in order

1. Tests in `packages/harness/test/`: `review-verdicts.test.ts` (AC-6, AC-7, AC-8, more AC-3 sample paths) and `pr-queue.test.ts` (AC-9, in a `review-verdicts` describe).
2. `scripts/pr-verdicts.mjs` (new, pure): body, changed files and sensitive paths in, problems out. Strips HTML comments, splits on `\r?\n`, reads only the Commands run section, never prints text from the description. The fixed word ends at the end of the line or at `,`, `.` or `;`, so `pass, round 2 of 2. More text` passes and `passed` fails.
3. `scripts/review-verdicts.mjs --check`: exit 0 when the verdicts pass; exit 1 with one `review-verdicts:` line per problem; exit 2 for a usage or git error or an unset `PR_BODY`. An empty `PR_BODY` is exit 1.
4. `scripts/pr-queue.mjs`: a finished red run is replaced only by a newer `success` of the same name and app. `cancelled` keeps its wider rule.
5. `.github/workflows/review-verdicts.yml` (new): the five events; 5-minute timeout; `contents: read`; checkout with `fetch-depth: 0` and `persist-credentials: false`; runs `node scripts/review-verdicts.mjs --check` with no install. Dependabot is `pull_request.user.login`, not `github.actor`.
6. `.github/security-paths.txt`, PR template, `open-pr` steps 8, 10 and 11 (no renumbering; a red `review-verdicts` check is fixed by editing the description, with the exact command).
7. `.claude/rules/pr.md`, `AGENTS.md` (the `review:verdicts` line only, no growth), `packages/harness/AGENTS.md`, `docs/setup.md` (AC-10 row).

### Known limits

- The workflow runs the PR's own script and workflow file, so a PR can weaken its own check. Read-only token, no secrets, and both files are on the sensitive list.
- Re-running an old green run by hand can clear a newer red one. The new `pr:queue` rule applies to every check; two workflows with the same job name could clear each other (none do).
- The check judges the whole PR, never `--base`. A stacked PR also counts its parent's changes until the parent merges.

## Plan: slice 3

Nothing here changes the approved spec.

### Files, in order

1. Tests in `packages/harness/test/review-verdicts.test.ts`: AC-11, AC-12 and more AC-6 cases.
2. `.github/workflows/ai-review.yml`:
   - `claude_args` gets one `--json-schema`, single-quoted JSON: an object with one required property `verdict`, an enum of `pass`, `blocked`, `partial`, and no other properties.
   - The Review step gets an `id`. Its prompt also says to return the verdict as the structured output, after the comment, as the In CI section says.
   - A last step gets `structured_output` only through `env` and exits 1 unless the verdict is `pass`. Inline `node -e` in the `run:` script: no new file, and the tests need no `jq` on the machine. It prints one `ai-review:` line and never the raw output. It has no `if:`: when the action fails, the job is already red.
3. `.claude/agents/reviewer.md`, In CI section: return `blocked` if there is any blocking finding, `partial` if the review is incomplete, else `pass`. `blocked` wins when both apply. The report format stays.
4. `scripts/pr-verdicts.mjs`: a gap found in slice 2's review. A second, contradicting verdict line written with `*`, `+`, a number, an indent, a quote or bold is not counted. Count every line that has the name, in any Markdown or case, so they give "more than one". The accepted form stays `- <name>: `.
5. Docs: `.claude/rules/pr.md` (red on `blocked` or `partial`, still not required), the header comment of `ai-review.yml`, the AC-13 row in `docs/setup.md`, the index row in `docs/specs/README.md`. Not `pr-loop.md`: the decision is already in this spec, and a second spec in the PR fails `pnpm slice:size`.

### Tests

| AC    | Proof                                                                                                                                                                      |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-11 | Parses the workflow: the schema, the output only in `env`, the step after the review. Runs the step's own `run:` text in bash with each value: only `pass` exits 0, else 1 |
| AC-12 | Reads the In CI section of `reviewer.md`                                                                                                                                   |
| AC-6  | A second Reviewer or Security line in each other list form exits 1 with one problem; a single `- ` line still passes                                                       |
| AC-10 | Live, on this slice's own open PR                                                                                                                                          |
| AC-13 | Live, after merge: needs the `ai-review` label and the CI reviewer turned on, both human steps                                                                             |

### Checked before building

- `claude-code-action` v1 sets `structured_output` only on success. With a schema and no output it fails the step itself.
- Not proven until AC-13: that the reviewer can return its verdict with `--permission-mode default` and no `StructuredOutput` entry in `--allowedTools`. `pr-loop` AC-4 fixes that list to eight tools. If it can't, the action fails and the check is red, never wrongly green.

## Plan: slice 4

Written and reviewed 2026-12-26 by the building session. Sam approved the behaviour of AC-14 on a decision card.

### Files, in order

1. Tests in `packages/harness/test/pr-queue.test.ts`, in the `review-verdicts` describe, with the existing `runs(check(id, conclusion, name, app))` and `pr({...})` edits. The default author in the fixture is not Dependabot.
2. `scripts/pr-queue.mjs`: when the head commit has `review-verdicts` runs, none is `success` and the PR's author is not `dependabot[bot]` (`pr.user.login`, the workflow's own test), add one reason. It names the check and says to edit the PR description to run it again. Everything else stays: `PASSED`, `replaced`, red and running runs.
3. `.claude/rules/pr.md`: the rule and the way out, in one sentence. The header comment of `review-verdicts.yml` only if it is now wrong.

### Decided with the plan

- One line per problem: a red or running `review-verdicts` run already gives a reason, so it gets no second line. A `cancelled` run replaced by a newer `skipped` one gives none today, so it gets the new reason.
- `neutral` is not `success`, so it is refused too.
- A commit with no `review-verdicts` run is queued as today.
- `docs/specs/agent-queue.md` is not edited: a second spec makes `pnpm slice:size` exit 1. The exception is written in the review-verdicts spec.

### Tests

| AC    | Refused                                                                                       | Queued                                                                                                 |
| ----- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| AC-14 | Only `skipped`; several `skipped`; only `neutral`; `cancelled`, then `skipped`. One line each | `success` with a `skipped` before or after it; Dependabot's PR with only `skipped`; no such run at all |
| AC-14 | Red then `skipped`, and running: exactly one line, the existing reason                        |                                                                                                        |

## Slices

| #   | State  | Branch                                 | PR   |
| --- | ------ | -------------------------------------- | ---- |
| 1   | merged | `claude/project-thread-ipi2rh-slice-1` | #91  |
| 2   | merged | `claude/project-thread-lfpcia`         | #94  |
| 3   | merged | `claude/project-thread-yy85o4`         | #96  |
| 4   | merged | `claude/project-thread-f23g1d`         | #103 |

## Next session

Start line: none. All four slices are merged.

Parser fix, 2026-12-26: `scripts/pr-verdicts.mjs` takes over the parser that job-alerts #179 and travel-map wrote (code blocks in lists and quotes, comments on a bullet or in a quote), plus three fixes. job-alerts, chin-up and travel-map have none of them:

- NAME and FINDING are placeholders only where the template puts them, so a verdict may use them as words.
- A second verdict line whose name is struck through counts.
- A name, finding or reason that starts with `<` is a placeholder, whatever its word.

Second parser fix, 2026-12-26, from the reviews of the first fix's ports. It is one file, `scripts/pr-verdicts.mjs`, and its AC-6 and AC-7 tests; port both whole:

- The parser follows quotes, list items and paragraphs as GitHub does. An unclosed `<!--` after text that only looks like a list mark no longer hides a second verdict line. A comment in a quote inside a list item (`- > <!--`) now hides the lines after it.
- A placeholder in quotes or Markdown is refused, in a name, a finding or a reason. A finding may still start with a quoted tag.
- A test proves that a line repeated in a quoted comment does not count.

Known gaps. In the first two, a line that GitHub hides still counts:

- A comment that starts in the middle of a paragraph and ends on a later line.
- A `-->` outside the quote or list item where the comment began. GitHub reads it as text, so the comment goes on.
- HTML blocks other than comments, such as `<details>`, are read as paragraphs.

Lessons:

- The CI reviewer returns structured output with no `StructuredOutput` entry in `--allowedTools`.
- The In CI rules in `reviewer.md` load from the base branch: test a change to them on a PR opened after it merges.
