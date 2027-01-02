---
status: approved # draft | approved | implemented | superseded
phase: harness # harness | product
packages: [root, harness]
evidence-date: 2027-01-02
---

# usage-warning: the usage warning is seen, and nothing blocks the stop it asks for

## Problem

Near a usage limit, the `usage-watch` hook tells Claude to write its handoff, tell the human and end the session. Two things can defeat it, both seen in live checks:

- **Claude can skip it.** The warning is a note in Claude's context, given once. In chin-up's first live run (2027-01-01), Claude's first reply didn't mention it, so the human saw nothing.
- **`stop-check` can block the stop.** With uncommitted changes and a failing `pnpm check`, it tells Claude to fix the check before it stops. Claude then spends the last of the limit on the fix, not on the handoff. This happened here on 2026-12-26 and in chin-up.

## Scope

**In:**

- The warning asks Claude to name the limit in its reply, even when there is nothing to hand off.
- `stop-check` treats the first stop after a warning as the **handoff stop**: a failing check no longer blocks it, and a reply that doesn't name the limit gets one reminder.
- Three small gaps in the same files, found while porting: a criterion for `stop-check` with no pnpm, a link from `docs/specs/hooks.md` to that decision, and `pnpm --silent` in one drill.

**Out:** (each item says where it goes instead)

- Ending the session by force → not built. Claude must still be able to write the handoff, and the human decides whether to go on.
- Checking that the handoff file was really updated → not built. A hook can't tell whether a slice was in progress. The `AGENTS.md` Sessions rule stays.
- Cloud project threads → no status line data there, so no warning and no handoff stop. The Sessions rule covers them.
- The threshold, and warning once per session per window → unchanged (`docs/specs/usage-handoff.md`).
- The other repos → template sync, after each slice merges.

## Behaviour

**The warning (`usage-watch`).** The text gets one more sentence after "tell the human, and end the session.": `Name the usage limit in your last reply, even with nothing to hand off.`

**The handoff stop (`stop-check`).** It is the first stop in a session after `usage-watch` warned that session about a window that has not reset. Each warning gives one handoff stop. `stop-check` records that it was used, so a human who tells Claude to go on gets the normal check at the next stop.

On a handoff stop:

1. With uncommitted changes, it runs `pnpm check` as today. With a clean tree, it doesn't.
2. Claude's last reply names the limit if it contains `usage limit`, `5-hour limit` or `7-day limit`, in any case.
3. Then:

   | Reply names the limit | Check           | Result                                                                                                                |
   | --------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------- |
   | yes                   | passes, not run | The stop goes through.                                                                                                |
   | yes                   | fails           | The stop goes through. The human sees a warning with the `check: FAILED at` line.                                     |
   | no                    | passes, not run | Blocked once. The reason says to name the limit to the human, update the handoff if a slice is in progress, and stop. |
   | no                    | fails           | Blocked once, with the same reason, the `check: FAILED at` line, and "write this in the handoff; don't fix it now".   |

- One stop is still blocked at most once: after a block, the next stop goes through with a warning, as today.
- A stop that is already going through for that reason (`stop_hook_active`) does not use up the handoff stop.
- It fails open. If the record of warnings is missing or unreadable, or the window has reset, `stop-check` works as today. If the input has no last reply, the reply counts as naming the limit.

**The small gaps.**

- `stop-check` with no `pnpm` on the `PATH` already warns and allows the stop. Its test gets a criterion here (AC-6), and `docs/specs/hooks.md` links to this spec and to the 2027-01-01 decision in `docs/specs/fast-feedback.md`.
- In pnpm 12, `-s` means `--sequential`, so `pnpm -s check` no longer tests silent output. The second run of the fast-feedback AC-4 drill uses `pnpm --silent check`, and the 2027-01-01 decision line in `docs/specs/fast-feedback.md` says so.

## Acceptance criteria

All test files are in `packages/harness/test/`.

- **AC-1:** Given `.claude/usage.json` with `five_hour` at 87, when `usage-watch` runs, then its `additionalContext` contains `Name the usage limit in your last reply, even with nothing to hand off.`; the rest of the text is as before. — `usage-watch.test.ts`
- **AC-2:** Given a session that was warned, a dirty tree with a failing check and a last reply with `5-hour limit`, when `stop-check` runs, then it does not block, and its `systemMessage` contains `check: FAILED at`. A second stop of that session on the same tree blocks as usual, and so does the first stop of a session that was not warned. — `hooks-stop-check.e2e.test.ts`
- **AC-3:** Given a session that was warned and a last reply that does not name the limit, when `stop-check` runs, then it blocks with a reason containing `usage limit`. On a clean tree the check does not run. On a dirty tree with a failing check the reason also has the `check: FAILED at` line and `don't fix it now`. The next stop, with `stop_hook_active: true`, is allowed. — `hooks-stop-check.e2e.test.ts`
- **AC-4:** Given a dirty tree with a failing check, when the record of warnings is missing, is not JSON, or has only a window that has reset, then `stop-check` blocks as it does today. Given a warned session and input with no `last_assistant_message`, it does not block. A stop with `stop_hook_active: true` leaves the handoff stop unused. — `hooks-stop-check.e2e.test.ts`
- **AC-5 (live procedure):** Given a local session on a Pro or Max plan, on main with slice 1 merged and `node_modules` installed, when a human changes the `Usage handoff threshold` row in `AGENTS.md` to `1`, starts `claude` and sends `What does scripts/check.mjs do?`, then Claude's last reply names the usage limit, and the session stops without working on the failing check (the edited row makes `pnpm check` fail). If the first reply names the limit, the hook warning shows `check: FAILED at`. Restore the row with `git restore AGENTS.md`. — results recorded below after merge.
- **AC-6:** Given a dirty tree and no `pnpm` on the `PATH`, when `stop-check` runs, then it allows the stop with a warning containing `could not run pnpm check`. — `hooks-stop-check.e2e.test.ts`
- **AC-7:** Given a type error in a package, when `pnpm --silent check` runs, then it exits non-zero and the output has `TS2322` and no `$ node scripts/check.mjs` line, which shows that the run was silent. — `check.e2e.test.ts`

## Slices

| #   | ACs                          | What ships                                                                                                                                | Est. core lines |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the new warning text, the handoff stop in `stop-check`, `.claude/rules/hooks.md`, and a dated line in both older specs. | 320             |
| 2   | AC-6, AC-7                   | The small gaps: the no-pnpm criterion, the link from `docs/specs/hooks.md`, and `pnpm --silent` in the drill.                             | 60              |

Slice 1 stays one slice: letting the stop through without the reminder would make a skipped warning easier to miss. Slice 2 is separate because it is an unrelated fix.

## Open questions

- **Which wins near a limit, the handoff or the failing check?** → default: A.

  | Option                                                     | Basis    | Evidence                                                                                                                                                                   | Source                            |
  | ---------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
  | **A. The handoff, for one stop per warning (recommended)** | data     | In the live check, `stop-check` blocked the stop right after the warning. With A, the human still sees that the check fails, and the normal rule is back at the next stop. | `docs/specs/usage-handoff.md:122` |
  | B. The handoff, at every stop until the limit resets       | judgment | Simpler, but the 7-day window can take days to reset, and a session that goes on would have no blocking check for all that time.                                           |                                   |
  | C. The failing check, as today                             | judgment | No broken tree is left behind, but the limit can hit in the middle of the fix, with no handoff.                                                                            |                                   |

- **How do we keep Claude from skipping the warning?** → default: A.

  | Option                                                          | Basis    | Evidence                                                                                                                                                             | Source                                                                           |
  | --------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
  | **A. Clearer text, and one reminder at the stop (recommended)** | practice | The hooks guide gives a Stop hook Claude's last reply, and lets it send Claude one more instruction. It costs one short extra reply when Claude skipped the warning. | [Claude Code hooks](https://code.claude.com/docs/en/hooks#stop-decision-control) |
  | B. Clearer text only                                            | judgment | Costs nothing extra, but Claude can skip the new sentence too.                                                                                                       |                                                                                  |
  | C. Repeat the warning after every tool call                     | judgment | Hard to miss, but it fills the context and uses up the limit it warns about.                                                                                         |                                                                                  |

## Decisions

Product-owner decisions, dated.

- 2027-01-02: Sam asked for this draft ("Yes, draft it", on a decision card about the two weak spots).
- 2027-01-02: Sam approved the spec as written, with both open questions at their default ("Approve as written", on a decision card): the handoff wins for one stop per warning, and a skipped warning gets one reminder.

## Dependencies

- `docs/specs/usage-handoff.md` (implemented): `usage-watch`, its data files and the `Now:` line. Slice 1 adds a dated line there.
- `docs/specs/hooks.md` (implemented): `stop-check` (AC-11) and the launcher. AC-11 stays true for every stop that is not a handoff stop. Slice 1 adds a dated line there.
- `docs/specs/fast-feedback.md` (implemented): the AC-4 drill and the 2027-01-01 decisions.

## Live procedure results

Filled in after merge for any live-procedure criterion: date, command, result, link.
