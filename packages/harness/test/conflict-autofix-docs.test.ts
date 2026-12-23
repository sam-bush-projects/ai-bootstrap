import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const SCRIPT = "scripts/conflict-autofix.mjs";
const WORKFLOW = ".github/workflows/conflict-autofix.yml";
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

type Step = { uses?: string; run?: string; if?: string; with?: Record<string, unknown> };
type Concurrency = { group: string; "cancel-in-progress": boolean };
type Job = { if?: string; permissions: object; concurrency?: Concurrency; steps: Step[] };
type Workflow = { on: object; concurrency?: Concurrency; jobs: { find: Job; fix: Job } };
function workflow(): Workflow {
  expect(existsSync(join(repoRoot, WORKFLOW)), `${WORKFLOW} exists`).toBe(true);
  return parse(read(WORKFLOW)) as Workflow;
}

/** The context of a run; GitHub's `==`, `&&`, `||` and `format()` read the same in JavaScript. */
const context = (event_name: string, event?: string) => ({
  github: { event_name, run_id: 77, event: { workflow_run: { event } } },
  format: (text: string, ...args: unknown[]) =>
    text.replace(/\{(\d)\}/g, (_, i) => String(args[+i])),
});
const fill = (text: string, ctx: object) =>
  text.replace(/\$\{\{(.*?)\}\}/gs, (_, expr: string) => String(runInNewContext(expr, { ...ctx })));

describe("conflict-autofix", () => {
  it("AC-3: runs on main's ci run and on dispatch, one at a time; a PR's ci run never starts or displaces a fix", () => {
    const { on, concurrency, jobs } = workflow();
    expect(on).toEqual({
      workflow_run: { workflows: ["ci"], types: ["requested"], branches: ["main"] },
      workflow_dispatch: { inputs: { pr: expect.anything() as unknown } },
    });
    const [push, dispatch] = [context("workflow_run", "push"), context("workflow_dispatch")];
    const prRun = context("workflow_run", "pull_request"); // also a fork PR from a branch named main
    const starts = (ctx: object) =>
      Boolean(runInNewContext(fill(jobs.find.if ?? "true", ctx), { ...ctx }));
    expect([push, dispatch, prRun].map(starts)).toEqual([true, true, false]);
    // A skipped job takes no job-level group, but a skipped run does take a workflow-level one.
    for (const c of concurrency ? [concurrency] : [jobs.find.concurrency, jobs.fix.concurrency]) {
      expect(c?.["cancel-in-progress"]).toBe(false);
      for (const ctx of [push, dispatch])
        expect(fill(c?.group ?? "", ctx)).toBe("conflict-autofix");
    }
    if (concurrency) expect(fill(concurrency.group, prRun)).not.toBe("conflict-autofix");
  });

  it("AC-3: job find is read-only, runs main's script, and skips with a notice when the secret is unset", () => {
    const { find } = workflow().jobs;
    expect(find.permissions).toEqual({ contents: "read", "pull-requests": "read" });
    const checkout = find.steps.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout?.uses).toBe("actions/checkout@v7");
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
    expect(checkout?.with?.ref).toMatch(/default_branch/);
    const text = find.steps.map((s) => s.run ?? "").join("\n");
    expect(text).toContain(`node ${SCRIPT} --list`);
    expect(JSON.stringify(find)).toContain("secrets.CLAUDE_CODE_OAUTH_TOKEN");
    expect(text).toMatch(/CLAUDE_CODE_OAUTH_TOKEN[^]*GITHUB_STEP_SUMMARY/);
  });

  it("AC-3: job fix gives Claude exactly the allowed tools and no github_token, and always labels and comments", () => {
    const { find, fix } = workflow().jobs;
    const write = {
      contents: "write",
      "pull-requests": "write",
      issues: "write",
      "id-token": "write",
    };
    expect(fix.permissions).toEqual(write);
    expect(fix).toMatchObject({ strategy: { "max-parallel": 1 }, "timeout-minutes": 15 });
    const claude = fix.steps.find((s) => s.uses === "anthropics/claude-code-action@v1")?.with;
    expect(claude?.claude_code_oauth_token).toBe("${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}");
    expect(claude).not.toHaveProperty("github_token");
    expect(claude?.allowed_bots, "main's merge queue starts the run").toBe(
      "github-merge-queue[bot]",
    );
    const args = String(claude?.claude_args);
    expect(args).toMatch(/--setting-sources user(?![\w,])/);
    expect(args).toMatch(/--max-turns 20(?!\d)/);
    const deny = ["pnpm", "npm", "npx", "node"].map((tool) => `Bash(${tool} *)`);
    expect(JSON.parse(/--settings '([^']+)'/.exec(args)?.[1] ?? "{}")).toMatchObject({
      sandbox: { enabled: false },
      permissions: { deny: expect.arrayContaining(deny) as unknown },
    });
    const allowed = [...args.matchAll(/--allowed-?tools "([^"]*)"/gi)].map((m) =>
      m[1]?.replace(/\$\{\{\s*matrix\.[\w.]*branch\s*\}\}/, "<branch>"),
    );
    const git = ["status", "diff", "log", "show", "add", "commit"].map((c) => `Bash(git ${c}:*)`);
    const push = "Bash(git push origin HEAD:<branch>)";
    expect(allowed).toEqual([["Read,Edit,Grep,Glob", ...git, push].join(",")]);

    // Branch names, file names and the `pr` input reach shell steps only through env.
    for (const run of [...find.steps, ...fix.steps].map((s) => s.run ?? "")) {
      expect(run).not.toMatch(/\b(pnpm|npm|npx)\b/);
      for (const [expr] of run.matchAll(/\$\{\{.*?\}\}/gs))
        expect(expr).not.toMatch(/needs\.|inputs|(?<!default_)branch|files|head|toJSON/i);
    }
    const last = fix.steps.at(-1);
    expect(last?.if).toMatch(/always\(\)/);
    for (const text of [
      "<!-- conflict-autofix -->",
      "conflict-autofix-failed",
      "git merge-base --is-ancestor",
      "Merge main by hand (open-pr step 11), then remove the label.",
    ])
      expect(last?.run).toContain(text);
  });

  it("AC-4: package.json and AGENTS.md name the script, the workflow, the three caps and the fork rule", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts["conflict:autofix"]).toBe(`node ${SCRIPT}`);
    const agents = read("AGENTS.md");
    const commands = sectionText(agents, "Commands");
    expect(commands).toContain(SCRIPT);
    expect(commands).toMatch(/conflict-autofix(\.yml| workflow)/);
    const paths = tableUnder(agents, "Architecture map").map((r) => r.Path);
    expect(paths).toEqual(expect.arrayContaining([`\`${SCRIPT}\``, `\`${WORKFLOW}\``]));
    const limits = tableUnder(agents, "Limits").filter((r) =>
      r.Limit?.startsWith("Conflict autofix"),
    );
    expect(limits.map((r) => [r.Limit, r.Value, r["Set in"]])).toEqual([
      ["Conflict autofix `--max-turns`", "20", `\`${WORKFLOW}\``],
      ["Conflict autofix job timeout", "15 min", `\`${WORKFLOW}\``],
      ["Conflict autofix PRs per run", "5", `\`${SCRIPT}\``],
    ]);
    const lines = sectionText(agents, "Pull requests").split("\n");
    const bullet = lines.find((l) => l.includes("conflict-autofix.yml"));
    for (const rule of [/merge commit/i, /same-repo/i, /never[^.]*fork|fork[^.]*never/i])
      expect(bullet).toMatch(rule);
  });

  it("AC-4: docs/setup.md has conflict-autofix rows for the secret, the app, both labels and AC-5", () => {
    const setup = read("docs/setup.md");
    const rows = sectionText(setup, "Repository settings").split("\n");
    for (const text of [
      "gh secret set CLAUDE_CODE_OAUTH_TOKEN",
      "https://github.com/apps/claude",
      "gh label create conflict-autofix-failed",
      "gh label create no-conflict-autofix",
    ]) {
      const row = rows.find(
        (l) => l.startsWith("|") && l.includes(text) && l.includes("conflict-autofix"),
      );
      expect(row, `a conflict-autofix row with ${text}`).toBeDefined();
    }
    const live = tableUnder(setup, "Pending live procedures").find(
      (r) => r.Spec === "conflict-autofix",
    );
    expect(live?.Criterion, "the live procedure row").toBe("AC-5");
  });

  it("AC-4: open-pr step 11 removes the conflict-autofix-failed label after the push", () => {
    const skill = read(".claude/skills/open-pr/SKILL.md");
    const step11 = skill.slice(skill.indexOf("\n11. "), skill.indexOf("\n12. "));
    const push = step11.indexOf("git push origin <branch>");
    const remove = step11.search(/gh api -X DELETE \S*\/labels\/conflict-autofix-failed/);
    expect(push).toBeGreaterThan(-1);
    expect(remove, "step 11 deletes the label, after the push").toBeGreaterThan(push);
  });
});
