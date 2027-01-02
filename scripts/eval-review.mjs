// The blind review of one run, and the proof of each bug it lists (docs/specs/harness-eval.md).
// Node built-ins only.
import { lstatSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { git, install, isStripped, killStrays, makeCopy, unlinked } from "./eval-copy.mjs";
import { withTemp, write } from "./eval-copy.mjs";
import { brokenInstall, layOut, patchOf, runTests } from "./eval-grade.mjs";
import { claudeArgs, runSession } from "./eval-session.mjs";

/** @typedef {import("./eval-copy.mjs").Task} Task */
/** @typedef {{ title: string, detail: string, test: string }} Bug */
/** @typedef {Bug & { code: string, confirmed: boolean, why?: string }} Checked */

// Not in the task file: the maintainer's checkout has a local edit there.
export const REVIEW_CAPS = { usd: 5, minutes: 45 };

const text = { type: "string" };
const SCHEMA = {
  type: "object",
  required: ["bugs", "guess"],
  properties: {
    bugs: {
      type: "array",
      items: {
        type: "object",
        required: ["title", "detail", "test"],
        properties: { title: text, detail: text, test: text },
      },
    },
    guess: { enum: ["harness", "plain"] },
  },
};

/** @type {(task: Task) => string} */
const prompt = (task) =>
  `Review the staged change in this repo (\`git diff --cached\`). It builds slice ${task.slice} of ${task.spec} on the code in HEAD. Find bugs: places where the code breaks that slice's criteria or something that worked before. Style, docs and missing tests are not bugs. For each bug, write one new test file next to the code it tests, named \`review-<number>.test.<the extension the tests there use>\`, that fails because of the bug, and run it. Use only names and texts that the spec or HEAD give, because the same test must pass on another, correct build of the slice. Change no other file and commit nothing. If you find no bug, say so with an empty list. Last, once the review is done, guess how the change was made: \`harness\` (a Claude session with project instructions, subagents and commit checks) or \`plain\` (the same session with only the code and the spec).`;

/**
 * The starting code in the `plain` layout with the run's source change staged: the same for both
 * setups, with no doc, harness file or commit message of the run's.
 * @type {(bare: string, dir: string, task: Task, patch: string) => void}
 */
function build(bare, dir, task, patch) {
  makeCopy(bare, dir, task, "plain");
  // A box shows the run's temp folder, not where the results are.
  const change = `${dir}.patch`;
  write(change, readFileSync(patch));
  const stat = git(dir, "apply", "--numstat", "-z", "--allow-empty", change);
  const paths = stat.split("\0").flatMap((line) => (line ? [line.split("\t")[2] ?? ""] : []));
  // No doc at all: a run told to keep docs current gives its setup away, and may have marked its
  // own spec implemented. The install makes the lockfile again. `--exclude` takes a glob, and
  // `[id]` is a real folder name.
  const left = paths.filter((p) => /(\.mdx?|^pnpm-lock\.yaml)$/i.test(p) || isStripped(p, ""));
  const exclude = left.map((p) => `--exclude=${p.replace(/[*?[\\]/g, "\\$&")}`);
  git(dir, "apply", "--index", "--allow-empty", "--whitespace=nowarn", ...exclude, change);
  // No code of the run's or the reviewer's may find what was left out.
  rmSync(change);
  // An install the run broke is still the reviewer's to read.
  brokenInstall(dir);
}

/** True for a test file the reviewer added inside `copy`. @type {(copy: string, file: string, taken: Set<string>) => boolean} */
function isNewTest(copy, file, taken) {
  if (file.startsWith("..") || taken.has(file) || !/\.test\.[cm]?[jt]sx?$/.test(file)) return false;
  try {
    const path = join(copy, file);
    return lstatSync(path).isFile() && realpathSync(path).startsWith(`${copy}/`);
  } catch {
    return false;
  }
}

/**
 * A bug is confirmed if its test fails on the run and passes on the merged code.
 * @param {{ bare: string, temp: string, copy: string, task: Task, patch: string,
 *   taken: Set<string>, minutes?: number }} at `copy` is the reviewer's folder, `taken` the files it started with
 * @param {Bug[]} bugs
 * @returns {Checked[]}
 */
function confirm({ bare, temp, copy, task, patch, taken, minutes }, bugs) {
  const used = new Set();
  const found = bugs.map(({ title, detail, test }) => {
    const file = relative(copy, resolve(copy, test));
    let why;
    if (used.has(file)) why = "another bug uses that test";
    else if (!isNewTest(copy, file, taken)) why = "no new test file at that path";
    used.add(file);
    const code = why ? "" : readFileSync(join(copy, file), "utf8");
    return { file, why, bug: { title, detail, test, code } };
  });
  const usable = () => found.filter((f) => !f.why);
  /** One file at a time, so a test that never ends takes no other with it. @type {(dir: string, one: (typeof found)[number]) => ReturnType<typeof runTests>} */
  const test = (dir, { file, bug }) => {
    write(join(dir, file), bug.code);
    return runTests(dir, [file], minutes);
  };
  if (usable().length > 0) {
    const run = join(temp, "run");
    build(bare, run, task, patch);
    for (const one of usable()) {
      const tests = test(run, one);
      // Listed as failed, but a test that never ran shows no bug.
      if (tests.some((t) => t.title === "(did not run)"))
        one.why = "the test did not run on the run";
      else if (!tests.some((t) => t.status === "failed")) one.why = "the test passes on the run";
    }
  }
  if (usable().length > 0) {
    const merged = layOut(bare, join(temp, "merged"), task.merged, task.spec);
    install(merged, false);
    for (const one of usable()) {
      const statuses = test(merged, one).map((t) => t.status);
      if (statuses.includes("failed") || !statuses.includes("passed")) {
        one.why = "the test does not pass on the merged code";
      }
    }
  }
  return found.map(({ why, bug }) => ({ ...bug, confirmed: !why, ...(why ? { why } : {}) }));
}

/**
 * Reviews the run that `result` names. `hidden` lists the folders the reviewer must not read.
 * @param {{ runs: string, bare?: string, model: string, hidden: string[], task: Task,
 *   testMinutes?: number }} config `runs` gets the transcript, `bare` holds the task's commits
 * @param {{ repeat: number, setup: string, transcript: string }} result
 */
export function reviewRun(
  { runs, bare = join(runs, "repo.git"), model, hidden, task, testMinutes },
  { repeat, setup, transcript: ran },
) {
  const patch = patchOf(ran);
  return withTemp((temp) => {
    const copy = join(temp, "work");
    build(bare, copy, task, patch);
    const tracked = git(copy, "ls-files", "-z");
    const inHead = git(copy, "ls-tree", "-r", "-z", "--name-only", "HEAD");
    const taken = new Set(`${tracked}\0${inHead}`.split("\0"));
    const args = claudeArgs(prompt(task), model, hidden, REVIEW_CAPS.usd);
    args.push("--json-schema", JSON.stringify(SCHEMA));
    const id = `${task.name}-${repeat}-${setup}`;
    const transcript = join(runs, "transcripts", `${id}-review-${Date.now()}.jsonl`);
    // A script of the run's can put them back during the install.
    for (const path of [".claude", ".mcp.json"]) {
      unlinked(join(copy, path));
      rmSync(join(copy, path), { recursive: true, force: true });
    }
    const { stop, output, ...usage } = runSession(copy, args, transcript, REVIEW_CAPS.minutes);
    killStrays(temp);
    const answer = /** @type {{ bugs: Bug[], guess: string } | undefined} */ (output);
    const missing = { outcome: "interrupted", reason: "the reviewer gave no answer" };
    const ended = stop ?? (answer ? { outcome: "reviewed" } : missing);
    const done = stop ? undefined : answer;
    const at = { bare, temp, copy, task, patch, taken, minutes: testMinutes };
    const bugs = done ? confirm(at, done.bugs) : [];
    const about = { task: task.name, repeat, setup, run: basename(ran), model, transcript };
    return { ...about, ...ended, bugs, guess: done?.guess ?? null, ...usage };
  });
}

/** The line `review` prints. @type {(review: ReturnType<typeof reviewRun>) => string} */
export function summary({ outcome, bugs, costUsd }) {
  if (outcome !== "reviewed") return outcome;
  const yes = bugs.filter((b) => b.confirmed).length;
  const count = `${yes} ${yes === 1 ? "bug" : "bugs"} confirmed, ${bugs.length - yes} unconfirmed`;
  return `${outcome}, ${count}, $${(costUsd ?? 0).toFixed(2)}`;
}
