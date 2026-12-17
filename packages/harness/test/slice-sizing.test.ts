import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const read = (path: string) => {
  const full = join(repoRoot, path);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
};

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
});
