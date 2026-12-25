---
spec: docs/specs/review-verdicts.md
---

# review-verdicts: handoff

## Plan

Slices 1 and 2: approved 2026-12-25 by Sam. Slice 3 has no plan yet: run `planner` for it and get it approved before building it.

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

## Slices

| #   | State       | Branch                                 | PR  |
| --- | ----------- | -------------------------------------- | --- |
| 1   | merged      | `claude/project-thread-ipi2rh-slice-1` | #91 |
| 2   | in review   | `claude/project-thread-lfpcia`         |     |
| 3   | not started |                                        |     |

## Next session

Start line: `Build slice 3 of docs/specs/review-verdicts.md`, in a new session from latest main, after slice 2 has merged.

Read: the spec, `.github/workflows/ai-review.yml`, `.claude/agents/reviewer.md` and `packages/harness/test/review-verdicts.test.ts`. Slice 3 has no approved plan: run `planner` first.

Lessons:

- `AGENTS.md` has 199 lines and a test allows fewer than 200: the next added line needs one removed. It also has a byte cap (18,000).
- AC-10 of slice 2 runs after merge: `docs/setup.md`, Pending live procedures.
