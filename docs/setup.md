# Human setup ledger

Every step only a human can do, in one place. An agent never does these steps; it gives the command, and after the human runs it, checks the result with the Verify command and updates this file.

- A PR that needs a new human step adds a row here, as well as listing it under Risks.
- State is as last verified. Update the date when you check.
- `pnpm setup:check` checks the repository settings below (ruleset, secret scanning, template flag, labels, auto-merge) and lists pending live procedures. Run it where `gh` is signed in; the sandbox hides `GH_TOKEN`.
- A project that copies the template replaces `sbush92/ai-bootstrap` and `@sbush92` first (see `README.md`).

## Repository settings

Last verified 2026-12-26 against `sam-bush-projects/ai-bootstrap`, with `pnpm setup:check` (6 ok, 0 fail).

| Step                                                                       | Command (human)                                                                                                                                                                                                                                                                                           | Verify (anyone)                                                                                                                                                                  | State                                                 |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Mark the repo as a template                                                | `gh api -X PATCH repos/sbush92/ai-bootstrap -F is_template=true`                                                                                                                                                                                                                                          | `gh api repos/sbush92/ai-bootstrap --jq .is_template` prints `true`                                                                                                              | done 2026-12-13 (`pnpm setup:check`)                  |
| Apply the `main` ruleset from the file                                     | No ruleset yet: `gh api -X POST repos/sbush92/ai-bootstrap/rulesets --input docs/github/ruleset-main.json`. One made in the UI: `gh api -X PUT repos/sbush92/ai-bootstrap/rulesets/<id> --input docs/github/ruleset-main.json`. Not while the merge queue is on: the file has no queue rule (notes below) | `gh api repos/sbush92/ai-bootstrap/rulesets/<id> --jq '[.rules[].type], .bypass_actors'` lists `deletion`, `non_fast_forward`, `pull_request`, `required_status_checks` and `[]` | done 2026-12-13 (ruleset `29421429`)                  |
| Require `pr-title` in the live `main` ruleset, after `pr-title.yml` merges | Run the command under "Require `pr-title`" below (ruleset `29421429`). Or in the UI: Settings, Rules, `main`, Require status checks, add `pr-title`                                                                                                                                                       | `gh api repos/{owner}/{repo}/rules/branches/main --jq '.[].parameters.required_status_checks[]?.context'` prints `check` and `pr-title`                                          | done 2026-12-26 (`pnpm setup:check`)                  |
| Secret scanning and push protection                                        | `gh api -X PATCH repos/sbush92/ai-bootstrap -f "security_and_analysis[secret_scanning][status]=enabled" -f "security_and_analysis[secret_scanning_push_protection][status]=enabled"`                                                                                                                      | `gh api repos/sbush92/ai-bootstrap --jq .security_and_analysis` shows both `enabled`                                                                                             | on 2026-12-26 (was found off that day)                |
| `retro` label                                                              | `gh label create retro`                                                                                                                                                                                                                                                                                   | `gh label list --search retro`                                                                                                                                                   | done                                                  |
| `template-sync` label, if there's a ledger                                 | `gh label create template-sync -R <owner>/<repo>`                                                                                                                                                                                                                                                         | `gh label list -R <owner>/<repo> --search template-sync`                                                                                                                         | not needed in the template (no ledger)                |
| CI AI reviewer (optional, costs your plan)                                 | `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN`; `gh label create ai-review`; `gh workflow enable ai-review.yml`                                                                                                                                                                       | `gh secret list` names the secret; `gh workflow list` shows `ai-review` active                                                                                                   | on since 2026-12-25: runs only with the label         |
| Merge queue (optional, org-owned repos)                                    | `gh api -X POST repos/{owner}/{repo}/rulesets --input docs/github/ruleset-merge-queue.json`, only if the queue is off. Read the merge queue notes below first                                                                                                                                             | `gh api repos/{owner}/{repo}/rules/branches/main --jq '.[].type'` lists `merge_queue`                                                                                            | on, as a rule inside `main` (seen 2026-12-22)         |
| Allow auto-merge, if the merge queue is on                                 | `gh api -X PATCH repos/{owner}/{repo} -F allow_auto_merge=true`. Without it GitHub refuses `pnpm pr:queue`, even with the queue on                                                                                                                                                                        | `gh api repos/{owner}/{repo} --jq .allow_auto_merge` prints `true`                                                                                                               | done (seen 2026-12-26)                                |
| Claude credential for `conflict-autofix`                                   | `claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN` and paste the token (the CI AI reviewer uses the same secret)                                                                                                                                                                          | `gh secret list` names it                                                                                                                                                        | done 2026-12-23; without it the workflow does nothing |
| Claude GitHub App for `conflict-autofix`                                   | Install https://github.com/apps/claude on the repository                                                                                                                                                                                                                                                  | The repository is listed in the app's installation settings                                                                                                                      | done 2026-12-17                                       |
| `conflict-autofix` labels                                                  | `gh label create conflict-autofix-failed`; `gh label create no-conflict-autofix`                                                                                                                                                                                                                          | `gh label list` shows both (`--search conflict-autofix` misses one)                                                                                                              | done 2026-12-23                                       |

Use the ruleset file, not the GitHub UI. The UI is easy to leave half-saved, and the file is what pr-loop AC-9 tests.

Require `pr-title` (adds the check to the live rules, so the `merge_queue` rule stays; safe to run twice):

```sh
gh api repos/{owner}/{repo}/rulesets/29421429 |
  jq '{name, target, enforcement, conditions, bypass_actors, rules} |
    (.rules[] | select(.type == "required_status_checks").parameters.required_status_checks) |=
      if any(.context == "pr-title") then . else . + [{"context": "pr-title"}] end' |
  gh api -X PUT repos/{owner}/{repo}/rulesets/29421429 --input -
```

A PR opened before `pr-title.yml` merged may wait for the check: edit its title to start it.

Merge queue notes:

- In `sam-bush-projects/ai-bootstrap` the queue is a rule inside the `main` ruleset (`29421429`), with squash merges and a 60-minute check timeout. Don't apply `ruleset-merge-queue.json` here too.
- Don't `PUT` `ruleset-main.json` over that ruleset while the queue is on: the file has no queue rule, so it turns the queue off. To add one check, use the Require `pr-title` command above as the pattern.
- `ruleset-merge-queue.json` sets a 15-minute check timeout, the same as the CI job timeout, so a slow or late-starting run can drop a PR from the queue. Consider raising it before you apply the file.
- To turn the queue off here, remove the rule from the `main` ruleset. Never delete that ruleset: it also holds the branch protection. Where the queue came from the file, delete only its own `merge-queue` ruleset: `gh api -X DELETE repos/{owner}/{repo}/rulesets/<id>`.

## Machines and sessions

| Step                                               | Command (human)                                                                                                                                                                | Verify                                                                         | State                                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Node 26                                            | None on the `claude` VM. Cloud threads start on Node 22: put a Node 26 from https://nodejs.org/dist/latest-v26.x/ first on `PATH`                                              | `node -v` prints `v26.`                                                        | done on the `claude` VM (2026-12-26, v26.15.0); needed in each cloud thread        |
| Node and pnpm on the bare `PATH` (pre-commit hook) | Link `node` and `pnpm` into `~/.local/bin`, or point `SIMPLE_GIT_HOOKS_RC` at a file that exports `PATH`                                                                       | `env -i PATH=/usr/bin:/bin sh -c 'command -v pnpm'` (or commit a no-op change) | done on the `claude` VM                                                            |
| Sandbox dependencies (Linux)                       | `sudo apt-get install -y bubblewrap socat`                                                                                                                                     | `command -v bwrap socat`                                                       | done on the `claude` VM                                                            |
| Ubuntu 24.04+: let `bwrap` create user namespaces  | Give `bwrap` an AppArmor profile with `userns` (Ubuntu's [user namespace restriction](https://discourse.ubuntu.com/t/understanding-apparmor-user-namespace-restriction/58007)) | In a sandboxed Claude session, `git status` works                              | done on the `claude` VM                                                            |
| Cloud environment, single-repo sessions            | Add `apt-get install -y bubblewrap socat` to the environment's setup script                                                                                                    | A new cloud session on `main` starts                                           | not needed for claude.ai project threads, which don't load `.claude/settings.json` |
| GitHub MCP token                                   | `read -rs GITHUB_MCP_PAT && export GITHUB_MCP_PAT` in the shell that starts Claude Code (scopes: GitHub MCP token, below)                                                      | `/mcp` in Claude Code shows `github` connected                                 | done 2026-12-13                                                                    |
| Remove an unexpected `.claude/settings.local.json` | Delete it if you didn't create it: it can auto-approve MCP servers                                                                                                             | `ls .claude/settings.local.json` fails                                         | check on each machine                                                              |

Status line: the project `statusLine` replaces your own. To keep yours, set `statusLine` in `.claude/settings.local.json`; you lose the usage warning unless your script pipes its stdin to `.claude/hooks/run.sh statusline`.

## GitHub MCP token

- A fine-grained personal access token, for this repository only, with read-only permissions: Metadata, Contents, Issues, Pull requests, Actions.
- Load it into the shell that starts Claude Code:

  ```sh
  read -rs GITHUB_MCP_PAT && export GITHUB_MCP_PAT
  ```

- Never put the token in a file: not `.mcp.json`, not a dotfile, not `~/.bashrc`, not shell history.
- One exception (product owner, 2026-12-13): a token file outside every repo, such as `~/.config/claude-mcp/github-token`, read by a `claude` shell function at launch. It needs `chmod 600`, and the human's `~/.claude/settings.json` must deny reading it:

  ```json
  {
    "permissions": { "deny": ["Read(~/.config/claude-mcp/**)"] },
    "sandbox": { "filesystem": { "denyRead": ["~/.config/claude-mcp/"] } }
  }
  ```

  Excluded commands (`gh`, `git push`, …) run outside the sandbox and can still read it.

- Without `GITHUB_MCP_PAT` the server does not connect; the rest of the session works. Cloud sessions have no token and use `gh` as before.

## Pending live procedures

A spec stays `approved (… pending after merge)` until these are recorded in it. Each needs the setting or the machine named. Run them before starting the next layer, or note here why not.

| Spec                   | Criterion   | Needs                                                                             | State                                               |
| ---------------------- | ----------- | --------------------------------------------------------------------------------- | --------------------------------------------------- |
| hooks                  | AC-13       | A local session on `main` with the hooks loaded                                   | done 2026-12-13                                     |
| mcp                    | AC-6        | A local session with `GITHUB_MCP_PAT` set                                         | done 2026-12-13                                     |
| pr-loop                | AC-8 case 4 | The CI reviewer turned on (row above)                                             | done 2026-12-25 (PRs 96 and 97)                     |
| pr-loop                | AC-9        | The ruleset applied from the file                                                 | done 2026-12-13                                     |
| guardrails             | AC-9        | A local sandboxed session (the `claude` VM)                                       | done 2026-12-13 except step 8 (pending)             |
| guardrails             | AC-10       | Secret scanning and push protection on                                            | done 2026-12-13                                     |
| learning-loop          | AC-11       | `retro` label, `gh workflow run retro.yml`                                        | done 2026-12-13                                     |
| learning-loop          | AC-12       | A retro run with the `retro` skill                                                | done 2026-12-13 (`docs/retros/2026-W50.md`, PR #19) |
| setup-check            | AC-7        | `pnpm setup:check` where `gh` is signed in, after merge                           | done 2026-12-13: 5 ok, 0 fail, exit 0               |
| vertical-slices        | AC-12       | `pnpm retro:collect` where `gh` is signed in, after merge                         | failed 2026-12-16 (PR 24 at 441 core lines)         |
| pre-push-review        | AC-10       | A local session on the `claude` VM with the hooks loaded                          | done 2026-12-16                                     |
| agent-commits          | AC-5        | `pnpm retro:collect` after merge, `gh` signed in                                  | done 2026-12-16                                     |
| merge-main-before-push | AC-5        | A local session on the `claude` VM with the hooks loaded, after merge             | pending                                             |
| session-per-slice      | AC-7        | Next spec's 2+ slices, each in a new session, after merge                         | pending                                             |
| cross-pr-conflicts     | AC-6        | Two open PRs that conflict, `pr-conflicts` workflow run, after merge              | pending                                             |
| cross-pr-conflicts     | AC-8        | The queue on (row above) and two scratch PRs, after merge                         | pending                                             |
| conflict-autofix       | AC-5        | The `conflict-autofix` rows above, then scratch PRs, after merge                  | done 2026-12-23                                     |
| agent-setup            | AC-4        | `curl` of the raw `bootstrap.md` URL, after merge                                 | done 2026-12-17                                     |
| agent-setup            | AC-5        | A fresh Claude Code session in an empty folder                                    | done 2026-12-17                                     |
| template-sync          | AC-8        | job-alerts' port merged and its `template-sync` label (row above)                 | pending                                             |
| model-selection        | AC-5        | One slice built in a local session on Opus, after slice 1 merges                  | pending                                             |
| agent-queue            | AC-7        | A green PR the human asked to queue, in a cloud thread; the same for a draft      | done 2026-12-23 (PRs 76, 79 and 82)                 |
| context-budget         | AC-5        | Read `merge-guard.mjs`; an `InstructionsLoaded` hook logs `hooks.md`              | done 2026-12-23 (container hook log, cloud thread)  |
| grill-me               | AC-5        | `/grill-me <idea>` with a real idea in Claude Code in this repo, after merge      | pending                                             |
| review-verdicts        | AC-5        | A scratch branch with an unsafe workflow; start at `open-pr` step 7               | done 2026-12-25                                     |
| review-verdicts        | AC-10       | Remove, then restore, the `Reviewer (in session)` line of an open PR              | done 2026-12-25 (PR 96)                             |
| review-verdicts        | AC-13       | CI reviewer on; a human labels `ai-review` a PR that breaks a criterion           | done 2026-12-25 (PR 97)                             |
| refactor-step          | AC-8        | The next slice built with `/implement-spec`, after slice 1 merges                 | done 2026-12-25                                     |
| approval-rules         | AC-5        | The next approved spec built in a cloud thread, after merge                       | pending                                             |
| retro-collect-accuracy | AC-5        | `pnpm retro:collect --since 2026-12-13` after merge, `gh` signed in               | done 2026-12-26                                     |
| commit-conventions     | AC-7        | The Require `pr-title` row (above), then a draft PR with a bad title, after merge | done 2026-12-26 (PR 122)                            |
| usage-handoff          | AC-6        | Trusted local Pro or Max session, after merge. `check` is red at 1: restore it    | done 2026-12-26                                     |
| harness-eval           | AC-6        | The maintainer's machine with Claude Code signed in, after slice 2 merges         | pending                                             |
| harness-eval           | AC-9        | The maintainer's go after AC-6, after slice 3 merges                              | pending                                             |
