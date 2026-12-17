import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = async () => {
  const mod = (await import("../src/handoffs.js")) as Record<string, unknown>;
  const check = mod["checkHandoffs"];
  expect(typeof check, "src/handoffs.ts exports checkHandoffs()").toBe("function");
  return check as (root: string) => string[];
};

const read = (path: string) => {
  const full = join(repoRoot, path);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
};

/** Writes `files` (repo-relative path → text) into a new temp root. */
function fakeRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "handoffs-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const SPEC = "---\nstatus: approved\n---\n\n# demo\n";

/** A handoff for `spec`, with the sections in `omit` left out. */
function handoff(spec: string, omit: string[] = []): string {
  const sections: Record<string, string> = {
    Plan: "Approved 2026-12-17 by Sam.\n\nPlan text.",
    Slices: "| # | State | Branch | PR |\n| - | - | - | - |\n| 1 | in review | claude/demo | |",
    "Next session": "Build slice 2 of docs/specs/demo.md.",
  };
  const body = Object.entries(sections)
    .filter(([name]) => !omit.includes(name))
    .map(([name, text]) => `## ${name}\n\n${text}\n`)
    .join("\n");
  return `---\nspec: ${spec}\n---\n\n# demo: handoff\n\n${body}`;
}

describe("session-per-slice", () => {
  it("AC-1: the repo's handoffs pass, and a handoff naming a missing spec or lacking Next session fails", async () => {
    const checkHandoffs = await load();

    expect(
      existsSync(join(repoRoot, "docs/handoffs/_template.md")),
      "docs/handoffs/_template.md",
    ).toBe(true);
    expect(
      existsSync(join(repoRoot, "docs/handoffs/session-per-slice.md")),
      "docs/handoffs/session-per-slice.md",
    ).toBe(true);
    expect(checkHandoffs(repoRoot)).toEqual([]);

    const missingSpec = checkHandoffs(
      fakeRoot({
        "docs/specs/demo.md": SPEC,
        "docs/handoffs/demo.md": handoff("docs/specs/missing.md"),
      }),
    );
    expect(missingSpec).toHaveLength(1);
    expect(missingSpec[0]).toMatch(/^handoffs: docs\/handoffs\/[^:]+\.md: /);
    expect(missingSpec[0]).toContain("missing.md");

    const noNext = checkHandoffs(
      fakeRoot({
        "docs/specs/demo.md": SPEC,
        "docs/handoffs/demo.md": handoff("docs/specs/demo.md", ["Next session"]),
      }),
    );
    expect(noNext).toHaveLength(1);
    expect(noNext[0]).toMatch(/^handoffs: docs\/handoffs\/[^:]+\.md: /);
    expect(noNext[0]).toContain("Next session");

    const templateOnly = checkHandoffs(
      fakeRoot({
        "docs/specs/demo.md": SPEC,
        "docs/handoffs/_template.md": "# template with no frontmatter or sections\n",
        "docs/handoffs/demo.md": handoff("docs/specs/demo.md"),
      }),
    );
    expect(templateOnly).toEqual([]);
  });

  it("AC-2: implement-spec reads the plan from the handoff, builds one slice, writes Next session and ends", () => {
    const skill = read(".claude/skills/implement-spec/SKILL.md");
    expect(skill, "implement-spec SKILL.md exists").not.toBe("");
    const steps = sectionText(skill, "Steps");
    const never = sectionText(skill, "Never");

    expect(steps, "names the handoff path").toMatch(/docs\/handoffs\/<slug>\.md/);
    expect(steps, "reuses the plan with no new approval").toMatch(
      /(no|without)\s+(a\s+)?(new|second|fresh|another)\s+(plan\s+)?approval|(not|never)\s+(re-?approv|ask\w*\s+(for\s+)?(a\s+)?(new\s+)?approval)/i,
    );
    expect(steps, "one slice per session").toMatch(
      /(one|single|exactly one)\s+slice\s+(per|each|in a|in one)\s+session|session\s+(builds|does|takes)\s+(exactly\s+)?one\s+slice/i,
    );
    expect(steps, "writes Next session").toMatch(/`?Next session`?/);
    expect(steps, "ends the session").toMatch(/\b(end|ends|stop|close)\b[^.\n]{0,40}\bsession\b/i);

    expect(never, "forbids a second slice in the same session").toMatch(
      /\b(second|another|next|more than one|two)\s+slices?\b[^.\n]*\b(same|this|one)\s+session\b|\bsession\b[^.\n]*\b(second|another|more than one|two)\s+slices?\b/i,
    );
  });

  it("AC-3: AGENTS.md has a Sessions section and a docs/handoffs/ map row", () => {
    const agents = read("AGENTS.md");
    const sessions = sectionText(agents, "Sessions");
    expect(sessions.trim(), "AGENTS.md has a `## Sessions` section").not.toBe("");

    expect(sessions, "one session per task or slice").toMatch(
      /one\s+session\s+(per|for each)\s+(task|slice)/i,
    );
    expect(sessions, "ends at a handoff").toMatch(/handoff/i);
    expect(sessions, "no CI polling in a building session").toMatch(
      /(never|no|not|don't|do not)\b[^.\n]{0,60}\b(poll\w*|watch\w*|sleep\w*|wait\w*)\b[^.\n]{0,40}\bCI\b|\bCI\b[^.\n]{0,40}\b(never|not)\b[^.\n]{0,30}\b(poll|watch|wait)/i,
    );
    expect(sessions, "summarized-context rule").toMatch(
      /summari[sz]ed[^.\n]{0,80}\b(finish|write|end)|\b(finish|write|end)\b[^.\n]{0,80}summari[sz]ed/i,
    );

    const rows = tableUnder(agents, "Architecture map");
    expect(
      rows.some((r) => (r["Path"] ?? "").includes("docs/handoffs/")),
      "Architecture map has a docs/handoffs/ row",
    ).toBe(true);
  });
});
