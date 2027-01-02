# Running the app

Tests can pass while the app is wrong. So before a change is reviewed, the agent runs the app and looks. A project that copies the template keeps the Rules and writes its own Recipe. Spec: `docs/specs/running-app-check.md`.

## Rules

**When.** Once per slice, after the `refactorer` and before the `reviewer`. The main session does it. It is needed when the change alters what a person or another program sees when the app runs, not for docs, tests, comments or a refactor that keeps behaviour. A later fix that changes what the app does repeats it before the push. Work that skips `implement-spec` gets it in `open-pr`, before the review.

**What counts as running.** Always a local copy, with made-up data and no real accounts. Never production, a live site or a home machine.

| Kind            | What the agent does                                                                           |
| --------------- | --------------------------------------------------------------------------------------------- |
| Web app         | Opens the changed page in a browser at phone size and uses it.                                |
| Server or email | Sends a real request to the local server. Outside services, email and AI included, are faked. |
| Phone app       | Runs the server as above and builds the app bundle. The human checks the app on a phone.      |
| No app to open  | Runs the changed command, script or hook the way its user does, in a temp repo if it writes.  |

**Steps.**

1. Read the Recipe below and start the app.
2. Use the changed part as a person would: the main path, and one path that goes wrong.
3. Compare what you see with the slice's criteria.
4. Stop everything you started, and leave no new file in the repo.
5. Write the `App check:` line. For a visual change, also show a screenshot in the project thread, or give the file's path in a local session. Never commit a screenshot.

**The line in the PR.** Exactly one, under Commands run, in one of these forms:

```markdown
- App check: ran: added a deck at phone size → it is first in the list and still there after a reload
- App check: not run: push messages need a real phone; row added to docs/setup.md
- App check: not needed: only docs changed
```

The `review-verdicts` check requires the line: it is red without one.

**A wrong result** goes back to the `implementer`. If a test can prove the rule, the `test-writer` adds that test first. Where no `implementer` runs (the light route, and work that skips `implement-spec`), the main session fixes it itself, test first if a test can prove the rule. The cap on fixes is in the `AGENTS.md` Limits table.

**Can't run** (no browser, or only a phone shows it): the line says `not run` and why, and `docs/setup.md` gets a row with what the human should check. This does not stop the PR.

**Only part can be checked:** the line says `ran`, and the PR's Risks name what only a real phone can show: the address bar, notices, rotation lock, another app's browser.

**In the sandbox.** On Linux each sandboxed command has its own `localhost`, so one command starts the server, waits for it, checks it and stops it:

```sh
node -e 'require("node:http").createServer((q, r) => r.end("hello\n")).listen(8123, "127.0.0.1")' & pid=$!
curl -s --noproxy 127.0.0.1 --retry 10 --retry-delay 1 --retry-connrefused http://127.0.0.1:8123/
kill "$pid"
```

It prints `hello`. Put your app's start command and address in place of these. Chromium needs `--no-sandbox` there.

## Recipe

The template has no app to open: no server, address, page or phone size. Run what the change touches, from the repo root, with made-up input. Nothing keeps running, so there is nothing to stop.

**A script that only reads** (`scripts/`):

```sh
node scripts/commit-subject.mjs --title "feat(web): add a deck"   # prints nothing, exit 0
node scripts/commit-subject.mjs --title "Added a deck"            # one commit-subject: line, exit 1
```

**A script that reads the PR description:**

```sh
PR_BODY=$'## Commands run\n\n- Security review: not needed\n' pnpm review:verdicts --check
```

It exits 1 and names the missing reviewer line and the missing `App check:` line. On a branch that changes a sensitive path it also asks for the security review.

**A script that reads or writes a repo:** make a temp repo, run it there, remove it.

```sh
repo=$PWD; tmp=$(mktemp -d)
(cd "$tmp" && git init -q && cp "$repo/AGENTS.md" . && git add AGENTS.md &&
  git -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false commit -qm "chore: start" &&
  echo "export const a = 1;" > a.mjs && node "$repo/scripts/slice-size.mjs" --base HEAD)
rm -rf "$tmp"
```

It prints `slice-size: 1 core lines (target 400, cap 600), specs touched: none`.

**A hook** (`.claude/hooks/`): give it the input Claude Code would send. Nothing in the input is run.

```sh
echo '{"tool_name":"Bash","tool_input":{"command":"gh pr merge 1"}}' | .claude/hooks/run.sh merge-guard   # denied, exit 2
echo '{"tool_name":"Bash","tool_input":{"command":"gh pr view 1"}}' | .claude/hooks/run.sh merge-guard    # prints nothing, exit 0
```
