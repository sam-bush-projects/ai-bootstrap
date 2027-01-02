# harness-eval fixtures

For `test/harness-eval.test.ts` and `test/harness-eval-on-request.test.ts`. All made up; no network.

| File           | What it is                                                                                                                                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claude.mjs`   | Fake `claude`: logs its call, snapshots its folder, does the next step in `steps.json`.                                                                                                                                                                                                                                         |
| `pnpm.mjs`     | Fake `pnpm`: `install` links vitest (fails on `INSTALL-ERROR`), `view` answers unless `offline`, `check` fails on `LINT-ERROR`, and on `NEEDS-HARNESS` without `.claude/`, `exec vitest` and `exec prettier` are real, `install` recreates `.claude/` and `.mcp.json` on `RECREATE-HARNESS`. Notes leaked variables in `leaks`. |
| `project.mjs`  | One scenario's folder, fakes and calls of the script.                                                                                                                                                                                                                                                                           |
| `repo.mjs`     | Builds the temp repo (starting and merged commits, a `red` and a `needy` branch) and the task files. Also the task repo of the `current` setup.                                                                                                                                                                                 |
| `template.mjs` | Tiny `ai-bootstrap` template repos for the `current` setup and the harness version.                                                                                                                                                                                                                                             |
| `gh.mjs`       | Fake `gh`: the `gh api` calls on issues, comments and pull requests, kept in `state.json`, logged in `gh.jsonl`. `failResult` fails one POST of a result.                                                                                                                                                                       |
| `requests.mjs` | The scenarios of `eval-requests.mjs`: a template repo, two tasks, issues and earlier results per folder.                                                                                                                                                                                                                        |
| `limits.mjs`   | More scenarios of `eval-requests.mjs`: the budget, restarts, a closed issue, a second pass and a killed one.                                                                                                                                                                                                                    |
| `verdict.mjs`  | More scenarios of `eval-requests.mjs`: a task that fails once or twice after a test it passed, and the extra run.                                                                                                                                                                                                               |
| `kinds.mjs`    | More scenarios of `eval-requests.mjs`: `Eval: #<pr>` and its refusals, and `Eval: plain`.                                                                                                                                                                                                                                       |
| `results.mjs`  | Results, reviews and transcripts written by hand, and the `report` scenarios.                                                                                                                                                                                                                                                   |
| `start/`       | The tiny project at the task's starting commit.                                                                                                                                                                                                                                                                                 |
| `merged/`      | What the merged commit changes: `double()`, its two `AC-2:` hidden tests and their fixture.                                                                                                                                                                                                                                     |

The test files are `*.test.mjs`, so this package's own Vitest skips them.

The `breaks` step commits on a new branch in a worktree, `.claude/worktrees/x`, and leaves the copy's `HEAD` at the starting commit. Grading must still find that commit.

Steps of the fake `claude`: `good`, `wrong`, `none`, `breaks`, `install`, `vitest`, `load` (bad commits), `limit`, `login`, `crash` (interrupted), `hang`, `cost` (caps), `leak`, `blocked` (GitHub in the transcript), `full`, `full-test` (disk full while grading: in `pnpm check`, or only in Vitest's report).

`tinker`'s relatives for `eval-requests.mjs`: `wait` holds the session until `go` is written, `close` closes every issue first, and `dear` costs $3 and `whole` $8, not $1.25. A pass there can run with its clock ahead.

`plant` commits what `pnpm` recreates harness files for, and `endless` reviews with a test that doesn't end.

`rich` commits a change that is wrong only below zero, plus every kind of file a reviewer must not see. In a review (`--json-schema`), `review` writes five bug tests and answers with them, `mute` answers with no structured output, and `limit` is a usage limit.

`tinker` also edits a copied script and adds a dependency; as a review it finds no bug. `move` does the same and first commits on the template's `main`.
