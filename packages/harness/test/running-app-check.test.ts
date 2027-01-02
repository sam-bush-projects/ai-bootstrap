import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";
import { repoPaths } from "../src/skills.js";

const DOC = "docs/running-the-app.md";

const read = (path: string) => {
  expect(existsSync(join(repoRoot, path)), `${path} exists`).toBe(true);
  return readFileSync(join(repoRoot, path), "utf8");
};
const section = (path: string, heading: string) => {
  const text = sectionText(read(path), heading);
  expect(text.trim(), `${path} has a \`## ${heading}\` section`).not.toBe("");
  return text;
};
/** Text without backticks, bold or line breaks, so patterns match across wrapping. */
const plain = (text: string) => text.replace(/[`*]/g, "").replace(/\s+/g, " ");
/** Step `n` of a numbered list: from its `n.` line up to the next numbered line. */
const step = (steps: string, n: number) =>
  steps.split(/^(?=\d+\. )/m).find((s) => s.startsWith(`${n}. `)) ?? "";

describe("running-app-check", () => {
  it("AC-1: the Rules name the four kinds, local copies, made-up data, stopping and screenshots", () => {
    const rules = plain(section(DOC, "Rules"));
    const required = [
      /web app/i,
      /server or email/i,
      /phone app/i,
      /no app to open/i,
      /local cop(y|ies)/i,
      /made-up data/i,
      /\bstop\w*\b[^.]*\bstarted\b/i,
      /(never|not)\b[^.]*\bcommit\w*[^.]*screenshot|screenshots?\b[^.]*\b(never|not) committed/i,
    ];
    for (const pattern of required) expect(rules).toMatch(pattern);
  });

  it("AC-1: every path and pnpm script the Recipe names exists", () => {
    const recipe = section(DOC, "Recipe");
    // Fenced blocks and backtick spans, split into words: `repoPaths` skips commands.
    const code = [...recipe.matchAll(/```[^\n]*\n([\s\S]*?)```|`([^`\n]+)`/g)]
      .map((m) => m[1] ?? m[2] ?? "")
      .join("\n");
    // `$repo/` is the checkout, as a temp-repo command names it: check whatever follows.
    const inCommands = code
      .split(/[\s"'=;()]+/)
      .filter((w) =>
        /^(\$repo\/|(\.\/)?(scripts|packages|docs|\.claude|\.github)\/)[^<>*$]+$/.test(w),
      )
      .map((w) => w.replace(/^\$repo\//, ""));
    const spans = repoPaths(recipe).filter((p) => !/:\/\/|^[/~$]/.test(p));
    const scripts = [...code.matchAll(/\bpnpm (?:run )?([a-z][\w:-]*)/g)]
      .map((m) => m[1] ?? "")
      .filter((name) => !["install", "exec", "add", "dlx"].includes(name));
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };

    const paths = [...new Set([...spans, ...inCommands])];
    expect(paths.length + scripts.length, "the Recipe names a path or script").toBeGreaterThan(0);
    expect(paths.filter((p) => !existsSync(join(repoRoot, p)))).toEqual([]);
    expect(scripts.filter((name) => !(name in pkg.scripts))).toEqual([]);
  });

  it("AC-2: implement-spec runs the app check between the refactorer and the reviewer, on both routes", () => {
    const path = ".claude/skills/implement-spec/SKILL.md";
    const steps = section(path, "Steps");
    const check = steps.search(/app[- ]check/i);
    expect(check, "Steps name the app check").toBeGreaterThan(-1);
    expect(check, "after the refactorer").toBeGreaterThan(steps.search(/Run `refactorer`/));
    expect(check, "before the reviewer").toBeLessThan(steps.search(/[Rr]un `reviewer`/));
    const light = step(section(path, "Light route"), 7);
    expect(light, "light route step 7").toMatch(/app[- ]check[\s\S]*reviewer/i);

    const nine = plain(step(steps, 9));
    expect(nine, "the main session does it").toMatch(
      /(main session|\byou\b)[^.]*app[- ]check|app[- ]check[^.]*(yourself|main session)/i,
    );
    expect(nine).toContain(DOC);
  });

  it("AC-2: a wrong result goes to the implementer, 2 failed fixes stop, and can't run adds a setup row", () => {
    const path = ".claude/skills/implement-spec/SKILL.md";
    const text = plain(section(path, "Steps"));
    expect(/wrong[^.]*implementer|implementer[^.]*wrong/i.test(text), "wrong → implementer").toBe(
      true,
    );
    const cantRun =
      /(can't|cannot|not run)\b[^.]*docs\/setup\.md|docs\/setup\.md[^.]*(can't|cannot|not run)/i;
    expect(cantRun.test(text), "can't run → docs/setup.md row").toBe(true);
    expect(plain(step(section(path, "Steps"), 10)), "repeated after a fix").toMatch(
      /app[- ]check/i,
    );
    expect(plain(read(path))).toMatch(/\b2 failed app-check fixes/i);
    expect(section(path, "Stop and report if")).toMatch(/app[- ]check/i);

    const row = tableUnder(read("AGENTS.md"), "Limits").find(
      (r) => r.Limit === "Failed app-check fixes before asking a human",
    );
    expect(row?.Value, "AGENTS.md Limits row").toBe("2");
  });

  it("AC-3: the PR template and open-pr each have one App check line under Commands run", () => {
    const skill = ".claude/skills/open-pr/SKILL.md";
    const template = ".github/pull_request_template.md";
    const body = step(section(skill, "Steps"), 8);
    const commands = {
      [template]: section(template, "Commands run"),
      [skill]: body.split("## Commands run")[1]?.split("## Migrations")[0] ?? "",
    };
    for (const [path, text] of Object.entries(commands)) {
      expect(text.match(/^\s*- App check:/gm) ?? [], `${path}: under Commands run`).toHaveLength(1);
      expect(read(path).match(/^\s*- App check:/gm) ?? [], `${path}: in the file`).toHaveLength(1);
    }
  });

  it("AC-3: open-pr runs a needed app check before its review, and repeats it after a fix", () => {
    const steps = section(".claude/skills/open-pr/SKILL.md", "Steps");
    const two = step(steps, 2);
    const check = two.search(/app[- ]check/i);
    expect(check, "step 2 names the app check").toBeGreaterThan(-1);
    expect(check, "before the review").toBeLessThan(two.search(/Run the `reviewer`/));
    expect(plain(two), "step 2 runs it when the change needs it and it has not run").toMatch(
      /\bif the change needs (the |an )?app[- ]check and it (has not|hasn't) (yet |already )?(been )?run( yet)?\b[^.]*\brun it\b/i,
    );
    const eleven = plain(step(steps, 11));
    expect(eleven, "step 11").toMatch(/app[- ]check/i);
    expect(eleven, "step 11").toMatch(/changes what the app does/i);
  });

  /** The text from one heading to the next one that starts with `to`. */
  const between = (path: string, from: string, to: string) => {
    const text = read(path);
    const start = text.indexOf(from);
    const end = text.indexOf(to, start + from.length);
    expect(start, `${path} has ${from}`).toBeGreaterThan(-1);
    expect(end, `${path} has ${to} after it`).toBeGreaterThan(start);
    return text.slice(start, end);
  };
  const WRITE_RECIPE =
    /\b(write|replace)\b[^.]*\bRecipe\b[^.]*docs\/running-the-app\.md|\b(write|replace)\b[^.]*docs\/running-the-app\.md[^.]*\bRecipe\b|docs\/running-the-app\.md[^.]*\b(write|replace)\b[^.]*\bRecipe\b/i;
  /** Without link targets, whose dots would end a sentence. */
  const prose = (text: string) => plain(text.replace(/\]\([^)]*\)/g, "]"));

  it("AC-6: the README's copy steps say to write the Recipe for a new app", () => {
    expect(prose(between("README.md", "### A.", "### B."))).toMatch(WRITE_RECIPE);
  });

  it("AC-6: add-package says to write the Recipe for a new app", () => {
    const steps = section(".claude/skills/add-package/SKILL.md", "Steps");
    expect(prose(steps)).toMatch(WRITE_RECIPE);
  });

  it("AC-6: the bootstrap prompt describes the step, its order and its cap", () => {
    const path = "docs/harness-bootstrap-prompt.md";
    const agents = plain(between(path, "### Layer 5:", "### Layer 6:"));
    expect(agents, "Layer 5").toMatch(/app[- ]check|\brun\w* the app\b/i);
    expect(agents, "Layer 5 says local and made-up data").toMatch(/made-up data/i);

    const workflow = between(path, "## 2. The workflow", "## 3.");
    const check = workflow.search(/app[- ]check|\brun\w* the app\b/i);
    expect(check, "section 2 has the step").toBeGreaterThan(-1);
    expect(check, "after the refactorer").toBeGreaterThan(workflow.search(/^\d+\. `refactorer`/m));
    expect(check, "before the reviewer").toBeLessThan(workflow.search(/^\d+\. `reviewer`/m));

    const guardrails = plain(between(path, "### Layer 10:", "### Layer 11:"));
    expect(guardrails, "Layer 10 caps the fixes").toMatch(/app[- ]check fix/i);

    const version = read(path).match(/Version 2\.(\d+), /);
    expect(Number(version?.[1]), "a new version").toBeGreaterThanOrEqual(12);
    expect(read(path), "the version line names the spec").toContain(
      "docs/specs/running-app-check.md",
    );
  });

  it("AC-6: AGENTS.md names docs/running-the-app.md and stays within its size limit", () => {
    expect(section("AGENTS.md", "Architecture map")).toContain(DOC);
    const row = tableUnder(read("AGENTS.md"), "Limits").find((r) => r.Limit === "AGENTS.md size");
    expect(Buffer.byteLength(read("AGENTS.md"))).toBeLessThanOrEqual(Number(row?.Value));
  });
});
