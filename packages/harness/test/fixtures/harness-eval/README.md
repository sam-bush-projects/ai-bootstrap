# harness-eval fixtures

For `test/harness-eval.test.ts`. All made up; no network.

| File         | What it is                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------- |
| `claude.mjs` | Fake `claude`: logs its call, snapshots its folder, does the next step in `steps.json`.     |
| `pnpm.mjs`   | Fake `pnpm`: `install` links vitest, `check` fails on `LINT-ERROR`, `exec vitest` is real.  |
| `repo.mjs`   | Builds the temp repo (starting and merged commits) and its task file.                       |
| `start/`     | The tiny project at the task's starting commit.                                             |
| `merged/`    | What the merged commit changes: `double()`, its two `AC-2:` hidden tests and their fixture. |

The test files are `*.test.mjs`, so this package's own Vitest skips them.

The `breaks` step commits on a new branch in a worktree, `.claude/worktrees/x`, and leaves the copy's `HEAD` at the starting commit. Grading must still find that commit.
