import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { headings, sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

/** The checker under test. Loaded per test, so each test fails on its own. */
const load = async () => {
  const mod = (await import("../src/specs.js")) as Record<string, unknown>;
  const check = mod["checkSpecSlices"];
  expect(typeof check, "src/specs.ts exports checkSpecSlices()").toBe("function");
  return {
    checkSpecSlices: check as (specsDir: string, agentsMd: string) => string[],
    LEGACY_UNSLICED: mod["LEGACY_UNSLICED"] as readonly string[] | undefined,
  };
};

const read = (path: string) => {
  const full = join(repoRoot, path);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
};
const fixtures = join(repoRoot, "packages/harness/test/fixtures/slices");

/** A Limits table with the default budgets, as checkSpecSlices() reads it from AGENTS.md. */
const LIMITS_MD = `# AGENTS.md

## Limits

| Limit                         | Value | Set in                          |
| ----------------------------- | ----- | ------------------------------- |
| Core lines per slice          | 400   | \`packages/harness/src/specs.ts\` |
| Acceptance criteria per slice | 5     | \`packages/harness/src/specs.ts\` |
`;

/** Header cells of the first table under `## heading`. */
function tableHeader(markdown: string, heading: string): string[] {
  const header = sectionText(markdown, heading)
    .split("\n")
    .find((l) => l.trim().startsWith("|"));
  if (!header) return [];
  return header
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

/** Numbered items of a section (`1. …` with its continuation lines). */
function numberedItems(section: string): string[] {
  return section.split(/\n(?=\d+\.\s)/).filter((item) => /^\d+\.\s/.test(item.trim()));
}

/** Bullets of a section (`- …` with its continuation lines). */
function bullets(section: string): string[] {
  return section.split(/\n(?=- )/).filter((item) => item.trim().startsWith("- "));
}

const BAD_CASES: Array<{ dir: string; wanted: string[] }> = [
  { dir: "no-table", wanted: ["no-table.md", "no Slices table"] },
  { dir: "unsliced-ac", wanted: ["unsliced-ac.md", "AC-7", "in no slice"] },
  { dir: "duplicate-ac", wanted: ["duplicate-ac.md", "AC-5", "in more than one slice"] },
  { dir: "unknown-ac", wanted: ["unknown-ac.md", "slice 2", "unknown criterion AC-9"] },
  { dir: "too-many-acs", wanted: ["too-many-acs.md", "slice 1", "criteria (budget 5)"] },
  {
    dir: "too-many-lines",
    wanted: ["too-many-lines.md", "slice 2", "core lines (budget 400)"],
  },
  { dir: "no-skeleton", wanted: ["no-skeleton.md", "slice 1", "Walking skeleton:"] },
];

describe("vertical-slices", () => {
  it("AC-1: the template has a Slices table after Acceptance criteria, and the README has Slice rules", () => {
    const template = read("docs/specs/_template.md");
    const h2 = headings(template, 2);
    const ac = h2.indexOf("Acceptance criteria");
    const slices = h2.indexOf("Slices");
    expect(ac, "_template.md has ## Acceptance criteria").toBeGreaterThan(-1);
    expect(slices, "_template.md has ## Slices").toBeGreaterThan(-1);
    expect(slices, "## Slices comes after ## Acceptance criteria").toBeGreaterThan(ac);
    expect(tableHeader(template, "Slices"), "Slices table header").toEqual([
      "#",
      "ACs",
      "What ships",
      "Est. core lines",
    ]);

    const rules = sectionText(read("docs/specs/README.md"), "Slice rules");
    expect(rules, "docs/specs/README.md has ## Slice rules").not.toBe("");
    expect(rules.toLowerCase(), "Slice rules name the walking skeleton").toContain(
      "walking skeleton",
    );
    expect(rules, "Slice rules name the core-lines Limits row").toContain("Core lines per slice");
    expect(rules, "Slice rules name the criteria Limits row").toContain(
      "Acceptance criteria per slice",
    );
  });

  it("AC-2: the good fixture (one slice at exactly 5 criteria, one at exactly 400 lines, a struck-through criterion) gives no messages", async () => {
    const { checkSpecSlices } = await load();
    expect(checkSpecSlices(join(fixtures, "good"), LIMITS_MD)).toEqual([]);
  });

  for (const c of BAD_CASES) {
    it(`AC-2: the ${c.dir} fixture gives exactly one message containing ${c.wanted.join(", ")}`, async () => {
      const { checkSpecSlices } = await load();
      const problems = checkSpecSlices(join(fixtures, c.dir), LIMITS_MD);
      expect(problems, `${c.dir}: exactly one message`).toHaveLength(1);
      for (const text of c.wanted)
        expect(problems[0], `${c.dir}: message names "${text}"`).toContain(text);
    });
  }

  it("AC-2: a spec named in LEGACY_UNSLICED (legacy/hooks.md, no Slices table) gives no messages", async () => {
    const { checkSpecSlices, LEGACY_UNSLICED } = await load();
    expect(Array.isArray(LEGACY_UNSLICED), "src/specs.ts exports LEGACY_UNSLICED").toBe(true);
    expect(checkSpecSlices(join(fixtures, "legacy"), LIMITS_MD)).toEqual([]);
  });

  it("AC-3: the repo's docs/specs pass checkSpecSlices(), and vertical-slices is not in LEGACY_UNSLICED", async () => {
    const { checkSpecSlices, LEGACY_UNSLICED } = await load();
    expect(Array.isArray(LEGACY_UNSLICED), "src/specs.ts exports LEGACY_UNSLICED").toBe(true);
    expect(
      (LEGACY_UNSLICED ?? []).filter((name) => name.includes("vertical-slices")),
      "vertical-slices is checked, not exempt",
    ).toEqual([]);
    expect(checkSpecSlices(join(repoRoot, "docs/specs"), read("AGENTS.md"))).toEqual([]);
  });

  it("AC-4: AGENTS.md Limits has the slice budgets set in specs.ts, Conventions says One slice per PR, and a budget of 100 fails the good fixture", async () => {
    const agentsMd = read("AGENTS.md");
    const rows = tableUnder(agentsMd, "Limits");
    const row = (limit: string) => rows.find((r) => r["Limit"] === limit);
    for (const [limit, value] of [
      ["Core lines per slice", "400"],
      ["Acceptance criteria per slice", "5"],
    ] as const) {
      expect(row(limit), `AGENTS.md Limits has a "${limit}" row`).toBeDefined();
      expect(row(limit)?.["Value"], `${limit} value`).toBe(value);
      expect(row(limit)?.["Set in"], `${limit} Set in`).toContain("packages/harness/src/specs.ts");
    }
    expect(sectionText(agentsMd, "Conventions"), "Conventions").toContain("One slice per PR");
    expect(agentsMd, "the old convention is gone").not.toContain("One layer or feature per PR");

    const { checkSpecSlices } = await load();
    const lowered = agentsMd.replace(/(\|\s*Core lines per slice\s*\|\s*)400\b/, "$1100");
    expect(lowered, "the copy has the budget at 100").not.toBe(agentsMd);
    const problems = checkSpecSlices(join(fixtures, "good"), lowered);
    expect(problems.length, "the good fixture fails at a budget of 100").toBeGreaterThan(0);
    for (const p of problems) {
      expect(p).toContain("good.md");
      expect(p).toContain("core lines (budget 100)");
    }
  });

  it("AC-5: write-spec slices the criteria with a walking skeleton, shows the Slices table for approval, and stops on an over-budget slice", () => {
    const skill = read(".claude/skills/write-spec/SKILL.md");
    const steps = numberedItems(sectionText(skill, "Steps"));
    expect(steps.length, "write-spec has numbered Steps").toBeGreaterThan(0);

    const sliceStep = steps.find(
      (s) => /\bslices?\b/i.test(s) && /walking skeleton/i.test(s) && /criteri/i.test(s),
    );
    expect(
      sliceStep,
      "one step groups the criteria into slices, slice 1 a walking skeleton",
    ).toBeDefined();
    expect(sliceStep, "the slice step names slice 1").toMatch(/slice 1/i);

    const approval = steps.find((s) => s.includes("Ask the human to approve"));
    expect(approval, 'the approval step ("Ask the human to approve")').toBeDefined();
    expect(approval, "the approval request shows the Slices table").toContain("Slices table");

    const stops = bullets(sectionText(skill, "Stop and report if"));
    expect(
      stops.some((b) => /\bslice\b/i.test(b) && /budget/i.test(b)),
      "Stop and report if lists a slice over budget",
    ).toBe(true);
  });
});
