## What changed and why

<!-- Two to five bullets. The problem, then what this PR does about it. -->

## Spec

Spec: docs/specs/<slug>.md
Slice: <n> of <m>

## Acceptance criteria

| AC   | Proved by                          | Status                   |
| ---- | ---------------------------------- | ------------------------ |
| AC-1 | `path/to/file.test.ts` (AC-1 test) | passing                  |
| AC-n | live procedure                     | pending, run after merge |

## Commands run

- `pnpm check` → `check: passed (…)`
- Route: <!-- "light", "full" or "light, then full: <reason>"; leave this line out if `implement-spec` was not used -->
- Refactor: <!-- "<n> changes", "nothing to change", "undone (<reason>)", "skipped (no source changed)" or "skipped (light route)"; leave this line out if `implement-spec` was not used -->
- App check: <!-- "ran: <did> → <saw>", "not run: <reason>" or "not needed: <reason>" -->
- Reviewer (in session): <!-- pass, round <n> of 2. Only if every changed file is Markdown under docs/: not run: <reason> -->
- Security review: <!-- pass, not needed, or accepted by <name>: <finding> -->
- Cause: <!-- bug fixes only, else leave this line out: <cause>, confirmed by <how> -->
- Bug test: <!-- bug fixes only, else leave this line out: <test name>, failed before the fix, passes after; or none, <reason> -->
- <!-- any other command run to verify, with its result -->

## Migrations

None.

## Risks

- Skipped checks and manual steps: <!-- list, or None -->.
- Slice size: <!-- within target, or over target and why the slice is still one concern -->.
- Reviewer should-fix findings not fixed here, each with a reason or follow-up: <!-- list, or None -->.
- Human setup (secrets, labels, repository settings), each with the exact commands to run: <!-- list, or None -->.

## Reviewer checklist

<!-- The agent ticks each item it has checked itself, and leaves the rest empty with a short reason after the item. The last one stays empty until the PR is queued. -->

- [ ] The spec is approved and linked above.
- [ ] Every acceptance criterion has an `AC-n:` test or a recorded live procedure.
- [ ] No test was weakened, skipped or edited to pass.
- [ ] Docs the change affects are updated (AGENTS.md, spec index).
- [ ] No secrets in the diff.
- [ ] Every check has finished and is green before merging.

---

Agents never merge or approve, and enable auto-merge only through `pnpm pr:queue`: their own PR once every check is green, any other only when the human asked. A human merges any PR an agent does not queue.
