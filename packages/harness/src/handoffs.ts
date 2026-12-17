import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseFrontmatter, sectionText } from "./markdown.js";

export const HANDOFF_SECTIONS = ["Plan", "Slices", "Next session"] as const;

/**
 * Checks every `docs/handoffs/*.md` under `root` (not `_template.md`): `spec:`
 * names an existing file, and the Plan, Slices and Next session sections exist.
 * Returns one `handoffs: docs/handoffs/<file>: <problem>` string per problem.
 */
export function checkHandoffs(root: string): string[] {
  const dir = join(root, "docs/handoffs");
  if (!existsSync(dir)) return [];
  const errors: string[] = [];
  const files = readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "_template.md");
  for (const file of files.sort()) {
    const fail = (problem: string) => errors.push(`handoffs: docs/handoffs/${file}: ${problem}`);
    const text = readFileSync(join(dir, file), "utf8");
    const spec = String(parseFrontmatter(text).data.spec ?? "").trim();
    if (spec === "") fail("frontmatter `spec:` is missing or empty");
    else if (!existsSync(join(root, spec))) fail(`spec file ${spec} does not exist`);
    for (const name of HANDOFF_SECTIONS) {
      if (sectionText(text, name).trim() === "") fail(`missing section "${name}"`);
    }
  }
  return errors;
}
