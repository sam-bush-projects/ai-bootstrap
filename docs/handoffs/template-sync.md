---
spec: docs/specs/template-sync.md
---

# template-sync: handoff

## Plan

Approved 2026-12-17 by Sam, with the spec (pull model, the default answer to every open question). Moved here from the project notes when slice 2 started.

Spec: docs/specs/template-sync.md.

- Slice 1 (AC-1, AC-3, AC-4): `scripts/template-sync.mjs` behind `pnpm template:sync`: reads the ledger, lists the upstream's PRs merged since `Since:` with no ledger row and no `template-sync` issue, oldest first. Tests in `packages/harness/test/template-sync.test.ts`, fixtures in `packages/harness/test/fixtures/template-sync/`.
- Slice 2 (AC-2, AC-5): `--open` opens one issue per PR left, oldest first, with `gh api -X POST repos/<repo>/issues -f title=… -f labels[]=template-sync -f body=…`; the body has the link, the merge date, the changed files (`/pulls/<n>/files`, or `files` in the `--input` JSON) and `Port it with the port-template skill.` `.github/workflows/template-sync.yml`: daily at 14:00 UTC and `workflow_dispatch`, `permissions` `contents: read` and `issues: write` only, `GITHUB_TOKEN` only, `actions/checkout@v7`, `timeout-minutes: 10`, a `concurrency` group, `node scripts/template-sync.mjs --open`, no `pnpm install`.
- Slice 3 (AC-6, AC-7, AC-8): `.claude/skills/port-template/SKILL.md`; root `AGENTS.md` (Commands, Skills, Architecture map); `docs/setup.md` label row and the AC-8 pending live procedure.

Carry-overs from the slice 1 review, for slice 2:

- The AC-3 test runs with `--open`; the no-ledger check stays ahead of everything `--open` triggers.
- Skip the repo lookup when `--input` is given without `--repo` and without `--open`.
- A two-PR `--open` fixture asserts oldest-first order.
- The fake `gh` returns an issue JSON for a POST.

Then one port thread per project (job-alerts, Portfolio): script, workflow, ledger (`Since:` = last full sync; Portfolio 2026-12-13) and the label (`gh label create template-sync -R <repo>`, human step). AC-8 runs after job-alerts' port.

## Slices

| #   | State     | Branch                       | PR  |
| --- | --------- | ---------------------------- | --- |
| 1   | merged    | claude/template-sync-slice-1 | #51 |
| 2   | merged    | claude/project-thread-ks6adb | #56 |
| 3   | in review | claude/project-thread-wvh2hw |     |

## Next session

Every slice is built once slice 3 merges. What is left happens in the projects, one new session per repo, from that repo's latest default branch:

Start line: `Port template-sync (docs/specs/template-sync.md in sam-bush-projects/ai-bootstrap) to job-alerts`. Then the same for Portfolio.

Read: the spec, this file, `.claude/skills/port-template/SKILL.md`, `scripts/template-sync.mjs`, `.github/workflows/template-sync.yml`.

Each port adds the script, workflow, skill and ledger (`Since:` = the last full sync; Portfolio 2026-12-13, job-alerts' date is found in its port), with its own spec. The human creates the label: `gh label create template-sync -R <owner>/<repo>`. After job-alerts' port merges, the maintainer runs AC-8, records the result in the spec and `docs/setup.md`, and the spec becomes `implemented`.

Port notes for the review line parser (#118), from the deleted `review-verdicts` handoff. A later parser fix may add to them, so read its PR too:

- Three fixes: NAME and FINDING are placeholders only where the template puts them; a second verdict line with a struck-through name counts; a name, finding or reason that starts with `<` is a placeholder.
- Portfolio: the whole parser and its AC-6 and AC-7 tests. job-alerts: the three fixes, and comments that open on a bullet or in a quote. chin-up and travel-map: the three fixes.
- Known gap, everywhere: a comment that opens in a quote inside a list item (`- > <!--`) does not hide the lines after it.

Port note for the one-week retro (#140, #141), from the deleted `retro-collect-week` handoff: Portfolio's retro is monthly, so its port passes the last full calendar month, not the last week.

Lessons:

- Slice 1 split in two after it measured 665 core lines with the spec in it: land a spec in its own PR when the code is near the cap.
- `docs/specs/skills.md` AC-1 and AC-8 missed `port-template`. Sam approved adding it in the `grill-me` PR (2026-12-25).
