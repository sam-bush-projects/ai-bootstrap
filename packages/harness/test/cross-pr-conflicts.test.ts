import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sectionText, tableUnder } from "../src/markdown.js";
import { repoRoot } from "../src/repo.js";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");

/** The numbered steps of a `## Steps` section, keyed by number: each runs up to the next `n.` line. */
function numberedSteps(steps: string): Map<number, string> {
  const result = new Map<number, string>();
  let current: number | undefined;
  for (const line of steps.split("\n")) {
    const m = /^(\d+)\. /.exec(line);
    if (m) {
      current = Number(m[1]);
      result.set(current, "");
    }
    if (current !== undefined) result.set(current, `${result.get(current)}${line}\n`);
  }
  return result;
}

const MERGE = "git merge --no-edit origin/main";
const PUSH = "git push origin <branch>";
const ORDER = [MERGE, "gh api", "refs/pull/<n>/head", "pnpm pr:conflicts"];

describe("cross-pr-conflicts", () => {
  it("AC-3: open-pr steps 7 and 11 merge main, list PRs with gh api, fetch refs/pull/<n>/head and run pnpm pr:conflicts, in that order, before the push", () => {
    const steps = numberedSteps(sectionText(read(".claude/skills/open-pr/SKILL.md"), "Steps"));
    for (const n of [7, 11]) {
      const step = steps.get(n) ?? "";
      let last = -1;
      for (const part of [...ORDER, PUSH]) {
        const at = step.indexOf(part);
        expect(at, `step ${n} contains \`${part}\``).toBeGreaterThan(-1);
        expect(at, `step ${n}: \`${part}\` comes after the previous command`).toBeGreaterThan(last);
        last = at;
      }
    }
  });

  it("AC-3: open-pr step 7 says a conflict goes under Risks and does not stop the push", () => {
    const steps = numberedSteps(sectionText(read(".claude/skills/open-pr/SKILL.md"), "Steps"));
    const step7 = steps.get(7) ?? "";
    const after = step7.slice(Math.max(0, step7.indexOf("pnpm pr:conflicts")));
    expect(after, "step 7 text after `pnpm pr:conflicts`").toMatch(/Risks/);
    expect(after).toMatch(/push anyway|does not stop the push|doesn't stop the push/i);
  });

  it("AC-3: package.json has the pr:conflicts script", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts["pr:conflicts"]).toBe("node scripts/pr-conflicts.mjs");
  });

  it("AC-3: AGENTS.md Commands and Architecture map name scripts/pr-conflicts.mjs", () => {
    const agents = read("AGENTS.md");
    expect(sectionText(agents, "Commands"), "Commands").toContain("pnpm pr:conflicts");
    expect(sectionText(agents, "Commands"), "Commands names the script").toContain(
      "scripts/pr-conflicts.mjs",
    );
    const row = tableUnder(agents, "Architecture map").find((r) =>
      r.Path?.includes("scripts/pr-conflicts.mjs"),
    );
    expect(row, "an Architecture map row for `scripts/pr-conflicts.mjs`").toBeDefined();
  });
});
