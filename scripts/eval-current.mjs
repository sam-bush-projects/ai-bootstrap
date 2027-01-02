// The `current` setup and the harness version (docs/specs/harness-eval-on-request.md).
// Node built-ins only.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { childEnv, exec, git, makeCopy, must, withTemp, write } from "./eval-copy.mjs";

/** @typedef {import("./eval-copy.mjs").Task} Task */

// Template files copied whole. `AGENTS.md` and `package.json` are joined with the task's.
const COPIED =
  /^(CLAUDE\.md|\.claude\/.*|\.github\/(security-paths\.txt|pull_request_template\.md)|scripts\/.*|docs\/([^/]+\.md|examples\/.*|specs\/README\.md|(specs|handoffs|briefs)\/_template\.md))$/;
const EVAL = /scripts\/(eval-|harness-eval)/;
/** @type {(path: string) => boolean} */
const isHarness = (path) =>
  COPIED.test(path) && !EVAL.test(path) && !/^docs\/(setup\.md$|harness-)/.test(path);

// `AGENTS.md` sections where the template describes only itself.
const OWN = ["Product", "Status", "Commands", "Architecture map", "Golden slice"];

/** The template's files at `commit` that a copy gets. @type {(harness: string, commit: string) => string[]} */
const harnessFiles = (harness, commit) =>
  git(harness, "ls-tree", "-r", "-z", "--name-only", commit).split("\0").filter(isHarness);

/** A file at a commit, or "" if it has none. @type {(repo: string, rev: string, path: string) => string} */
function show(repo, rev, path) {
  const r = exec(repo, "git", ["show", `${rev}:${path}`]);
  return r.status === 0 ? r.stdout.toString() : "";
}

/** The text above the first `## ` heading (named ""), then each section. `## ` in a code fence is text. */
function sections(/** @type {string} */ markdown) {
  let part = { name: "", lines: /** @type {string[]} */ ([]) };
  const parts = [part];
  let fence = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("```")) fence = !fence;
    else if (!fence && line.startsWith("## ")) {
      part = { name: line.slice(3).trim(), lines: [] };
      parts.push(part);
    }
    part.lines.push(line);
  }
  return parts.map(({ name, lines }) => ({ name, text: lines.join("\n").trim() }));
}

/** The template's `AGENTS.md` with the task's own sections. One the task lacks is left out. */
function joinAgents(/** @type {string} */ template, /** @type {string} */ task) {
  const own = new Map(sections(task).map(({ name, text }) => [name, text]));
  // The task's product text is what it has above its first section, without the title.
  const product = own
    .get("")
    ?.replace(/^# .*$/m, "")
    .trim();
  own.set("Product", product ? `## Product\n\n${product}` : "");
  const parts = sections(template).map((s) => (OWN.includes(s.name) ? own.get(s.name) : s.text));
  return `${parts.filter(Boolean).join("\n\n")}\n`;
}

/** The `package.json` commands a task gets. @type {(manifest: string) => Record<string, string>} */
function commands(manifest) {
  /** @type {Record<string, string>} */
  const scripts = JSON.parse(manifest || "{}").scripts ?? {};
  const wanted = Object.entries(scripts).filter(
    ([name, run]) => name !== "check" && run.startsWith("node scripts/") && !EVAL.test(run),
  );
  return Object.fromEntries(wanted);
}

/** Puts the harness of `commit` into `dir`. Returns the files to format. */
function addHarness(
  /** @type {string} */ harness,
  /** @type {string} */ commit,
  /** @type {string} */ agents,
  /** @type {string} */ dir,
) {
  const files = harnessFiles(harness, commit);
  // git keeps the executable bits. The throwaway index leaves the template repo as it was.
  withTemp((temp) => {
    const env = { ...childEnv(), GIT_INDEX_FILE: join(temp, "index") };
    const at = [`--git-dir=${harness}`, `--work-tree=${dir}`, "--literal-pathspecs"];
    // From the bare repo, which a box would not show. `dir` is a copy no session has run in.
    must(harness, "git", [...at, "checkout", "-q", commit, "--", ...files], env);
  });
  write(join(dir, "AGENTS.md"), joinAgents(show(harness, commit, "AGENTS.md"), agents));
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  pkg.scripts = { ...pkg.scripts, ...commands(show(harness, commit, "package.json")) };
  write(join(dir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  return [...files, "AGENTS.md", "package.json"];
}

/**
 * A task's `plain` copy with the template's harness at `commit` on it. Returns the start commit's ID.
 * @type {(bare: string, harness: string, dir: string, task: Task, commit: string) => string}
 */
export function makeCurrent(bare, harness, dir, task, commit) {
  const agents = show(bare, `${task.merged}~1`, "AGENTS.md");
  return makeCopy(bare, dir, task, "plain", (at) => addHarness(harness, commit, agents, at));
}

/** `manifest` with the commands the harness added taken out again, as `original` had them. */
function withoutCommands(
  /** @type {string} */ manifest,
  /** @type {string} */ original,
  /** @type {string} */ template,
) {
  let pkg;
  try {
    pkg = JSON.parse(manifest);
  } catch {
    // The run broke it: the reviewer reads it as it is.
    return manifest;
  }
  const before = JSON.parse(original);
  for (const name of Object.keys(commands(template))) {
    if (before.scripts?.[name] !== undefined && pkg.scripts) {
      pkg.scripts[name] = before.scripts[name];
    } else delete pkg.scripts?.[name];
  }
  // Unchanged apart from those: keep the original bytes, so the diff is empty.
  return isDeepStrictEqual(pkg, before) ? original : `${JSON.stringify(pkg, null, 2)}\n`;
}

/**
 * The run's change from `base` to `head` as a patch that applies to the `plain` copy, which the
 * review builds: without the harness files, and `package.json` without the harness commands.
 * @param {{ bare: string, copy: string, task: Task, harness: string, commit: string }} at
 * @param {string} base
 * @param {string} head
 * @returns {Buffer}
 */
export function plainPatch({ bare, copy, task, harness, commit }, base, head) {
  const original = show(bare, `${task.merged}~1`, "package.json");
  const template = show(harness, commit, "package.json");
  const left = harnessFiles(harness, commit);
  // `rev` with another `package.json`, as a tree made in a throwaway index.
  const treeWith = (/** @type {string} */ rev, /** @type {(text: string) => string} */ edit) =>
    withTemp((temp) => {
      const env = { ...childEnv(), GIT_INDEX_FILE: join(temp, "index") };
      must(copy, "git", ["read-tree", rev], env);
      const text = show(copy, rev, "package.json");
      // The run may have removed it.
      if (text) {
        write(join(temp, "package.json"), edit(text));
        const blob = git(copy, "hash-object", "-w", join(temp, "package.json"));
        must(copy, "git", ["update-index", "--cacheinfo", `100644,${blob},package.json`], env);
      }
      return must(copy, "git", ["write-tree"], env).toString().trim();
    });
  const from = treeWith(base, () => original);
  const to = treeWith(head, (text) => withoutCommands(text, original, template));
  const paths = [".", ...left.map((path) => `:(exclude,literal)${path}`)];
  return must(copy, "git", ["diff", "--binary", "--no-renames", from, to, "--", ...paths]);
}

/** True if what a copy takes from `path` differs between `commit` and its first parent. */
function measured(
  /** @type {string} */ harness,
  /** @type {string} */ commit,
  /** @type {string} */ path,
) {
  /** @type {((text: string) => unknown) | undefined} */
  let part;
  if (path === "AGENTS.md") {
    part = (text) => sections(text).flatMap((s) => (OWN.includes(s.name) ? [] : [s.text]));
  } else if (path === "package.json") part = commands;
  else return isHarness(path);
  const [now, before] = [commit, `${commit}~1`].map((rev) =>
    JSON.stringify(part(show(harness, rev, path))),
  );
  return now !== before;
}

/**
 * The last commit on `commit`'s first-parent line that changed what a `current` copy measures.
 * Nothing if there was no harness yet.
 * @type {(harness: string, commit: string) => string | undefined}
 */
export function harnessVersion(harness, commit) {
  // One `git log` for all changed paths, so only two files ever need their content compared.
  const log = git(
    harness,
    ...["-c", "core.quotePath=false", "-c", "log.showRoot=true", "log", "--first-parent"],
    ...["--diff-merges=first-parent", "--no-renames", "--name-only", "--format=%x01%H", commit],
  );
  for (const entry of log.split("\x01").slice(1)) {
    const [id = "", ...paths] = entry.split("\n").filter(Boolean);
    if (paths.some((path) => measured(harness, id, path))) return id;
  }
  return undefined;
}
