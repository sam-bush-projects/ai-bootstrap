// Finds conflicts between this branch and other open PRs: `pnpm pr:conflicts [--head <ref>] <ref>...`.
// Each <ref> is an open PR's head (fetched as refs/remotes/origin/pr/<n>, shown as #<n>; any other
// ref is shown by name). Merges are simulated in memory with `git merge-tree --write-tree`
// (git 2.38 or later): no working tree, index or ref changes.
//
// For each ref: skip it if it is already in --head; report and skip it if it conflicts with
// origin/main (GitHub shows that one); otherwise check it against --head (default HEAD).
// Prints to stdout and exits 0 (no conflicts, or no refs), 1 (conflicts), or 2 on an error
// (one `pr-conflicts:` line on stderr, nothing on stdout).
// Paths with special characters come back quoted by git (core.quotePath); they are shown as is.
// Node built-ins only.
import { spawnSync } from "node:child_process";

/**
 * Prints one error line and exits 2.
 * @param {string} reason
 * @returns {never}
 */
function fail(reason) {
  process.stderr.write(`pr-conflicts: ${reason}\n`);
  process.exit(2);
}

/**
 * Runs git in the current directory; stderr is captured, never passed through.
 * @param {string[]} args
 * @returns {{ status: number, stdout: string, stderr: string }}
 */
function git(args) {
  const r = spawnSync("git", args, { encoding: "utf8", stdio: "pipe" });
  if (r.error) fail(`git ${args[0]}: ${r.error.message}`);
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/**
 * How a ref is shown: `#<n>` for a PR ref, else its name.
 * @param {string} ref
 * @returns {string}
 */
function display(ref) {
  const m = /^(?:refs\/remotes\/)?origin\/pr\/(\d+)$/.exec(ref);
  return m ? `#${m[1]}` : ref;
}

/**
 * Simulates merging `ref` into `base`.
 * @param {string} base
 * @param {string} ref
 * @returns {string[] | null} conflicted paths (de-duplicated), or null when it merges cleanly
 */
function conflictPaths(base, ref) {
  const r = git(["merge-tree", "--write-tree", "--name-only", "--no-messages", base, ref]);
  if (r.status === 0) return null;
  if (r.status !== 1) {
    if (/usage:|unknown option|write-tree/i.test(r.stderr)) fail("needs git 2.38 or later");
    fail(`git merge-tree failed: ${r.stderr.trim().split("\n")[0] || `exit ${r.status}`}`);
  }
  return [
    ...new Set(
      r.stdout
        .split("\n")
        .slice(1)
        .filter((line) => line !== ""),
    ),
  ];
}

let head = "HEAD";
/** @type {string[]} */
const refs = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === "--head") {
    const value = argv[++i];
    if (!value) fail("--head needs a ref");
    head = value;
  } else if (arg.startsWith("-")) {
    fail(`unknown option ${arg}`);
  } else {
    refs.push(arg);
  }
}

const version = /git version (\d+)\.(\d+)/.exec(git(["version"]).stdout);
if (version && (Number(version[1]) < 2 || (Number(version[1]) === 2 && Number(version[2]) < 38))) {
  fail("needs git 2.38 or later");
}

if (refs.length === 0) {
  process.stdout.write("pr-conflicts: no open PRs to check\n");
  process.exit(0);
}

for (const ref of [head, "origin/main", ...refs]) {
  if (git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).status !== 0) {
    fail(`unknown ref ${ref}`);
  }
}

let out = "";
let checked = 0;
let conflicting = 0;
for (const ref of refs) {
  const name = display(ref);
  const inHead = git(["merge-base", "--is-ancestor", ref, head]);
  if (inHead.status === 0) continue;
  if (inHead.status !== 1) fail(`git merge-base failed: ${inHead.stderr.trim().split("\n")[0]}`);
  if (conflictPaths("origin/main", ref)) {
    out += `pr-conflicts: ${name} conflicts with origin/main (GitHub shows it), skipped\n`;
    continue;
  }
  checked++;
  const paths = conflictPaths(head, ref);
  if (paths) {
    conflicting++;
    out += `pr-conflicts: HEAD conflicts with ${name} in ${paths.join(", ")}\n`;
  }
}

out +=
  conflicting > 0
    ? `pr-conflicts: ${conflicting} of ${checked} open PRs conflict with HEAD\n`
    : `pr-conflicts: no conflicts with ${checked} open PRs\n`;
process.stdout.write(out);
process.exit(conflicting > 0 ? 1 : 0);
