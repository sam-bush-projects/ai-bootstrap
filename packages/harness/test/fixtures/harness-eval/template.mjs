// Tiny `ai-bootstrap` template repos for `harness-eval-on-request.test.ts`. See README.md.
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { repoAt } from "./repo.mjs";

/** The template files a `current` copy gets, besides `AGENTS.md`. */
export const COPIED = [
  ...["CLAUDE.md", ".claude/settings.json", ".claude/rules/a.md", ".claude/agents/a.md"],
  ...[".claude/skills/a/SKILL.md", ".claude/hooks/run.sh", ".claude/hooks/a.mjs"],
  ...[".github/security-paths.txt", ".github/pull_request_template.md"],
  ...["scripts/check.mjs", "scripts/handoffs.mjs", "scripts/lib/a.mjs"],
  ...["docs/testing.md", "docs/models.md", "docs/examples/a.md", "docs/examples/slice/a.ts"],
  ...["docs/specs/README.md", "docs/specs/_template.md"],
  ...["docs/handoffs/_template.md", "docs/briefs/_template.md"],
];
/** Template files a `current` copy must not get. */
export const LEFT_OUT = [
  ...["README.md", ".mcp.json", ".github/workflows/ci.yml", "packages/harness/a.ts"],
  ...["scripts/harness-eval.mjs", "scripts/harness-eval-tasks.json", "scripts/eval-copy.mjs"],
  ...["docs/specs/other.md", "docs/handoffs/other.md", "docs/briefs/other.md"],
  ...["docs/retros/README.md", "docs/github/a.md", "docs/evals/a.md", "docs/setup.md"],
  ...["docs/harness-plan.md", "docs/harness-bootstrap-prompt.md"],
];

export const SECTIONS = [
  ...["Product", "Status", "Commands", "Architecture map", "Dependency rules"],
  ...["Golden slice", "Conventions"],
];

/**
 * What the file at `path` holds in version `tag`. `scripts/check.mjs` fits in 100 columns, not 60.
 * @type {(path: string, tag: string) => string}
 */
export const content = (path, tag) => {
  const label = `${tag} ${path}`;
  if (path === "CLAUDE.md") return `@AGENTS.md\n\n${label}\n`;
  if (path === "scripts/check.mjs") {
    return `// ${tag}\nexport const total = 1111111 + 2222222 + 3333333 + 4444444 + 5555555;\n`;
  }
  if (path.endsWith(".json")) return `{ "v": "${label}" }\n`;
  if (path.endsWith(".sh")) return `#!/bin/sh\n# ${label}\n`;
  if (/\.(mjs|ts)$/.test(path)) return `// ${label}\n`;
  return `${label}\n`;
};

/** The template's `AGENTS.md`; `tags` changes the version of some sections. @type {(tags?: Record<string, string>) => string} */
export const agents = (tags = {}) =>
  `# AGENTS.md\n\n${SECTIONS.map((s) => `## ${s}\n\n${tags[s] ?? "v1"} template ${s}\n`).join("\n")}`;

/** The template's `package.json`, with extra scripts and dependencies. */
const manifest = (scripts = {}, vitest = "1.0.0") => {
  const all = {
    check: "node scripts/check.mjs",
    handoffs: "node scripts/handoffs.mjs",
    "slice:size": "node scripts/slice-size.mjs",
    "eval:harness": "node scripts/harness-eval.mjs",
    "eval:requests": "node scripts/eval-requests.mjs",
    lint: "eslint .",
    ...scripts,
  };
  return `${JSON.stringify({ scripts: all, devDependencies: { vitest } }, null, 2)}\n`;
};

/** @type {(root: string, name: string, env: NodeJS.ProcessEnv) => ReturnType<typeof repoAt> & { dir: string, bare: () => string }} */
export function makeTemplateRepo(root, name, env) {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  const repo = repoAt(dir, env);
  repo.git("init", "-q", "-b", "main");
  for (const path of [...COPIED, ...LEFT_OUT]) repo.write(path, content(path, "v1"));
  chmodSync(join(dir, ".claude/hooks/run.sh"), 0o755);
  repo.write("AGENTS.md", agents());
  repo.write("package.json", manifest());
  const bare = () => {
    repo.git("clone", "-q", "--bare", dir, `${dir}.git`);
    return `${dir}.git`;
  };
  return { ...repo, dir, bare };
}

/**
 * The commit to copy, then a later one on `main` that changes every copied file and adds a rule.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export function makeTemplate(root, env) {
  const repo = makeTemplateRepo(root, "template", env);
  const commit = repo.commit("v1");
  for (const path of [...COPIED, ".claude/rules/later.md"]) repo.write(path, content(path, "v2"));
  repo.write("AGENTS.md", agents({ Conventions: "v2" }));
  repo.commit("v2");
  return { harness: repo.bare(), commit };
}

/**
 * A history, and for each of its commits on `main` the harness version at it.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 */
export function makeHistory(root, env) {
  const repo = makeTemplateRepo(root, "history", env);
  let version = repo.commit("v1");
  /** @type {{ what: string, commit: string, version: string }[]} */
  const steps = [{ what: "the first commit", commit: version, version }];
  /** @type {(what: string, measured: boolean, commit: string) => void} */
  const step = (what, measured, commit) => {
    if (measured) version = commit;
    steps.push({ what, commit, version });
  };
  /** @type {(what: string, measured: boolean, path: string, text: string) => void} */
  const change = (what, measured, path, text) => {
    repo.write(path, text);
    step(what, measured, repo.commit(what));
  };
  /** @type {Record<string, string>} */
  const tags = {};
  for (const section of ["Product", "Status", "Commands", "Architecture map", "Golden slice"]) {
    tags[section] = "v2";
    change(`AGENTS.md ${section}`, false, "AGENTS.md", agents(tags));
  }
  change("a dependency bump", false, "package.json", manifest({}, "2.0.0"));
  change("the check command", false, "package.json", manifest({ check: "node x.mjs" }, "2.0.0"));
  for (const path of ["scripts/eval-copy.mjs", "scripts/harness-eval-tasks.json"]) {
    change(path, false, path, content(path, "v2"));
  }
  change("another spec", false, "docs/specs/other.md", "v2\n");
  change("a rule", true, ".claude/rules/a.md", "v2\n");
  change("a script", true, "scripts/handoffs.mjs", "// v2\n");
  const command = { "pr:queue": "node scripts/pr-queue.mjs" };
  change("a node scripts/ command", true, "package.json", manifest(command, "2.0.0"));
  tags.Conventions = "v2";
  change("another AGENTS.md section", true, "AGENTS.md", agents(tags));

  // A branch from before a change on `main`: against its second parent, the merge changes a rule.
  repo.git("branch", "side");
  change("a rule on main", true, ".claude/rules/a.md", "v3\n");
  const merge = (/** @type {string} */ branch) => {
    const id = ["-c", "user.name=t", "-c", "user.email=t@example.invalid"];
    repo.git(...id, "-c", "commit.gpgsign=false", "merge", "-q", "--no-ff", "--no-edit", branch);
    return repo.git("rev-parse", "HEAD");
  };
  repo.git("switch", "-q", "side");
  repo.write("docs/specs/side.md", "side\n");
  repo.commit("side");
  repo.git("switch", "-q", "main");
  step("a merge of a spec", false, merge("side"));
  // A rule changed on a branch counts at its merge, not at the branch's own commit.
  repo.git("switch", "-q", "-c", "rule");
  repo.write(".claude/rules/a.md", "v4\n");
  repo.commit("rule on a branch");
  repo.git("switch", "-q", "main");
  step("a merge of a rule", true, merge("rule"));
  return { harness: repo.bare(), steps };
}
