import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const read = (path: string) => {
  const full = join(repoRoot, path);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
};

/** Numbered items of a section (`1. …` with its continuation lines). */
function numberedItems(section: string): string[] {
  return section.split(/\n(?=\d+\.\s)/).filter((item) => /^\d+\.\s/.test(item.trim()));
}

/** Text after the `## heading` line to the end of the file (code fences may hold `## ` lines). */
function textFrom(markdown: string, heading: string): string {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  return start === -1 ? "" : lines.slice(start + 1).join("\n");
}

describe("slice-sizing", () => {
  it("AC-3: AGENTS.md Limits has the target (400) and the hard cap (600), both set in scripts/slice-size.mjs", () => {
    const rows = tableUnder(read("AGENTS.md"), "Limits");
    const row = (limit: string) => rows.find((r) => r["Limit"] === limit);

    const target = row("Core lines per slice");
    expect(target, 'Limits has a "Core lines per slice" row').toBeDefined();
    expect(target?.["Value"], "target value").toBe("400");
    // vertical-slices AC-4 and the Limits pattern check read the first path: keep specs.ts first.
    expect(target?.["Set in"], "target Set in names specs.ts first").toMatch(
      /^`packages\/harness\/src\/specs\.ts`/,
    );
    expect(target?.["Set in"], "target Set in names slice-size.mjs").toContain(
      "scripts/slice-size.mjs",
    );

    const cap = row("Core lines per slice, hard cap");
    expect(cap, 'Limits has a "Core lines per slice, hard cap" row').toBeDefined();
    expect(cap?.["Value"], "cap value").toBe("600");
    expect(cap?.["Set in"], "cap Set in names slice-size.mjs").toContain("scripts/slice-size.mjs");

    const script = read("scripts/slice-size.mjs");
    expect(script, "slice-size.mjs records the target").toMatch(
      /Core lines per slice: 400(?![0-9])/,
    );
    expect(script, "slice-size.mjs records the cap").toMatch(
      /Core lines per slice, hard cap: 600(?![0-9])/,
    );
  });

  it("AC-4: Slice rules has ### Size signs naming all six signs, target is for planning, cap is the stop, and write-spec step 7 checks the signs", () => {
    const rules = sectionText(read("docs/specs/README.md"), "Slice rules");
    expect(rules, "README has ## Slice rules").not.toBe("");
    const lines = rules.split("\n");
    const at = lines.findIndex((l) => l.trim() === "### Size signs");
    expect(at, "Slice rules has a ### Size signs line").toBeGreaterThanOrEqual(0);
    const after = lines.slice(at + 1).join("\n");
    for (const sign of [
      "Two intents",
      "Wide context",
      "Generic helper inside the slice",
      "Heavy test setup",
      "Pass-through",
      "Copied boilerplate",
    ]) {
      expect(after, `Size signs names "${sign}"`).toContain(sign);
    }
    expect(rules, "Slice rules says the target is for planning").toMatch(/target[^.\n]*plan/i);
    expect(rules, "Slice rules says the cap is the stop").toMatch(/cap[^.\n]*stop/i);

    const steps = sectionText(read(".claude/skills/write-spec/SKILL.md"), "Steps");
    const step7 = numberedItems(steps).find((i) => /^7\./.test(i.trim()));
    expect(step7, "write-spec has a step 7").toBeDefined();
    expect(step7?.toLowerCase(), "write-spec step 7 mentions size signs").toContain("size signs");
  });

  it("AC-5: planner report has a Size signs: line and a step checks the signs; reviewer steps name the signs, git diff -w --numstat and the cap under Should fix", () => {
    const planner = read(".claude/agents/planner.md");
    const report = textFrom(planner, "Report format");
    const idx = report.indexOf("### Slice");
    expect(idx, "planner Report format has ### Slice").toBeGreaterThanOrEqual(0);
    expect(report.slice(idx), "### Slice template has a Size signs: line").toMatch(/^Size signs:/m);
    const pSteps = numberedItems(sectionText(planner, "Steps"));
    expect(
      pSteps.some((i) => /size signs/i.test(i) && /slice/i.test(i)),
      "a planner step checks each slice against the size signs",
    ).toBe(true);

    const rSteps = numberedItems(sectionText(read(".claude/agents/reviewer.md"), "Steps"));
    expect(
      rSteps.some((i) => /size signs/i.test(i) && i.includes("Should fix")),
      "a reviewer step reports size signs under Should fix",
    ).toBe(true);
    expect(
      rSteps.some((i) => i.includes("git diff -w --numstat")),
      "a reviewer step measures with git diff -w --numstat",
    ).toBe(true);
    expect(
      rSteps.some((i) => /core lines/i.test(i) && i.includes("cap") && i.includes("Should fix")),
      "a reviewer step reports core lines over the cap under Should fix",
    ).toBe(true);
  });
});
