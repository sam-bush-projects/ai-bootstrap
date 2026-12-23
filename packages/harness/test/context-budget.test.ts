import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkGuardrails } from "../src/guardrails.js";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = async () => {
  const mod = (await import("../src/context-budget.js")) as Record<string, unknown>;
  const check = mod["checkContextBudget"];
  expect(typeof check, "src/context-budget.ts exports checkContextBudget()").toBe("function");
  return check as (root: string) => string[];
};

/** Writes `files` (repo-relative path → text) into a new temp root. */
function fakeRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "context-budget-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

/** An AGENTS.md whose Limits table has the rows in `rows` as `[Limit, Value]`. */
function agentsMd(rows: Array<[string, string]>, extra = ""): string {
  const table = rows.map(([name, value]) => `| ${name} | ${value} | this file |`).join("\n");
  return [
    "# AGENTS.md",
    "",
    "## Product",
    "",
    `A demo — with a multi-byte dash and café.${extra}`,
    "",
    "## Limits",
    "",
    "| Limit | Value | Set in |",
    "| ----- | ----- | ------ |",
    "| Review rounds with blocking findings before asking a human | 2 | this file |",
    table,
    "",
    "## Boundaries",
    "",
    "- None.",
    "",
  ].join("\n");
}

/** A root whose AGENTS.md is well under its cap, plus `files`. */
const rootWith = (files: Record<string, string>) =>
  fakeRoot({ "AGENTS.md": agentsMd([["AGENTS.md size", "100000"]]), ...files });

const SKILL = (body: string) =>
  `---\nname: demo\ndescription: A demo skill.\n---\n\n# demo\n\n## Read first\n\n${body}\n`;
const AGENT = (body: string) =>
  `---\nname: demo\ndescription: A demo agent.\ntools: Read\n---\n\n# demo\n\n## Steps\n\n${body}\n`;

/** The 1-based line of `needle` in `text`. */
const lineOf = (text: string, needle: string) =>
  text.split("\n").findIndex((l) => l.includes(needle)) + 1;

describe("context-budget", () => {
  it("AC-1: an AGENTS.md over its Limits row fails with its UTF-8 size; a missing row fails; under the cap and the real repo pass", async () => {
    const checkContextBudget = await load();

    // Over the cap: n is the size in UTF-8 bytes, not characters.
    const over = agentsMd([["AGENTS.md size", "100"]]);
    const n = Buffer.byteLength(over, "utf8");
    expect(n, "fixture has multi-byte characters").toBeGreaterThan(over.length);
    expect(checkContextBudget(fakeRoot({ "AGENTS.md": over }))).toEqual([
      `context-budget: AGENTS.md is ${n} bytes, cap 100 (AGENTS.md Limits)`,
    ]);

    // No row: the missing-row error.
    expect(checkContextBudget(fakeRoot({ "AGENTS.md": agentsMd([]) }))).toEqual([
      'context-budget: AGENTS.md Limits has no "AGENTS.md size" row',
    ]);

    // Under the cap: nothing.
    expect(checkContextBudget(rootWith({}))).toEqual([]);

    // The real repo: nothing.
    expect(checkContextBudget(repoRoot)).toEqual([]);
  });

  it("AC-2: a skill or agent line that reads AGENTS.md as a file fails with its path and line; pointers and package reads pass; the real repo passes", async () => {
    const checkContextBudget = await load();

    // A skill line `Read AGENTS.md`.
    const skillPath = ".claude/skills/demo/SKILL.md";
    const skill = SKILL("- Something else first.\n\n1. Read AGENTS.md first.");
    const skillErrors = checkContextBudget(rootWith({ [skillPath]: skill }));
    expect(skillErrors, "one error for the skill line").toHaveLength(1);
    expect(skillErrors[0]).toContain(skillPath);
    expect(skillErrors[0]).toMatch(
      new RegExp(`:${lineOf(skill, "1. Read AGENTS.md first.")}(?!\\d)`),
    );

    // An agent line ``Read `AGENTS.md` ``.
    const agentPath = ".claude/agents/demo.md";
    const agent = AGENT("1. Read `AGENTS.md`, `docs/testing.md` and the spec.");
    const agentErrors = checkContextBudget(rootWith({ [agentPath]: agent }));
    expect(agentErrors, "one error for the agent line").toHaveLength(1);
    expect(agentErrors[0]).toContain(agentPath);
    expect(agentErrors[0]).toMatch(new RegExp(`:${lineOf(agent, "Read `AGENTS.md`")}(?!\\d)`));

    // Pointers to sections, and reads of package AGENTS.md files, pass.
    const allowed = rootWith({
      ".claude/skills/ok/SKILL.md": SKILL("- `AGENTS.md` (in context): Limits, Boundaries"),
      ".claude/agents/ok.md": AGENT(
        "1. Read `packages/x/AGENTS.md`.\n2. Read the package `AGENTS.md` files.",
      ),
    });
    expect(checkContextBudget(allowed)).toEqual([]);

    // The real repo's skills and agents: nothing (the AGENTS.md size row is checked in AC-1).
    const realErrors = checkContextBudget(repoRoot).filter((e) =>
      /\.claude\/(skills|agents)\//.test(e),
    );
    expect(realErrors).toEqual([]);
  });

  it("AC-4: Sessions names the three handoff triggers, Limits has the 50% threshold, and settings sets it as a string that checkGuardrails() accepts", () => {
    const agents = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");
    const settingsText = readFileSync(join(repoRoot, ".claude/settings.json"), "utf8");
    const settings = JSON.parse(settingsText) as { env?: Record<string, unknown> };
    const key = "CLAUDE_AUTOCOMPACT_PCT_OVERRIDE";

    // One Sessions rule: end at a handoff on any of the three triggers.
    const triggers = [
      /\bend/i,
      /handoff/i,
      /\bPR\b[^,.;]*\bopen\b|\bopen(s|ed)?\b[^,.;]*\bPR\b/i,
      /\bcompact(ion|ed|s)?\b/i,
      /\bhalf\b[^,.;]*\bwindow\b/i,
    ];
    const rules = sectionText(agents, "Sessions")
      .split("\n")
      .filter((l) => l.startsWith("- "));
    expect
      .soft(
        rules.filter((rule) => triggers.every((t) => t.test(rule))),
        "one Sessions rule ends at a handoff on PR open, compaction and half the window",
      )
      .toHaveLength(1);

    const row = tableUnder(agents, "Limits").find((r) => r["Limit"] === "Auto-compact threshold");
    expect.soft(row?.["Value"], "Limits row `Auto-compact threshold`").toBe("50%");

    expect.soft(settings.env?.[key], `.claude/settings.json env.${key}`).toBe("50");
    expect.soft(checkGuardrails(settingsText), "the real settings pass").toEqual([]);

    // A wrong value or a number is rejected; settings without `env` still pass.
    const withEnv = (env: unknown) => checkGuardrails(JSON.stringify({ ...settings, env }));
    for (const bad of ["80", 50]) {
      expect
        .soft(withEnv({ [key]: bad }), `env.${key} ${JSON.stringify(bad)} is rejected`)
        .toEqual([expect.stringContaining(key)]);
    }
    expect.soft(withEnv(undefined), "no env key").toEqual([]);
  });
});
