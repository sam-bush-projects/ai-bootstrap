import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readLimit } from "../../../scripts/core-lines.mjs";

/** A line that tells the model to read root `AGENTS.md` as a file. */
const READS_AGENTS_MD = /\bread\s+`?AGENTS\.md\b/i;

/** Skill and agent files under `root`, as repo-relative paths. */
function promptFiles(root: string): string[] {
  const files: string[] = [];
  const skills = join(root, ".claude/skills");
  if (existsSync(skills)) {
    for (const name of readdirSync(skills).sort()) {
      if (existsSync(join(skills, name, "SKILL.md"))) files.push(`.claude/skills/${name}/SKILL.md`);
    }
  }
  const agents = join(root, ".claude/agents");
  if (existsSync(agents)) {
    for (const name of readdirSync(agents).sort()) {
      if (name.endsWith(".md")) files.push(`.claude/agents/${name}`);
    }
  }
  return files;
}

// AGENTS.md size: 33000 (AGENTS.md Limits; the checker reads it from there).
/**
 * Checks what every session loads (spec: docs/specs/context-budget.md): root
 * `AGENTS.md` stays within its `AGENTS.md size` Limits row (bytes), and no
 * skill or agent tells the model to read `AGENTS.md`, which is already in
 * context. Returns one message per problem; empty means within budget.
 */
export function checkContextBudget(root: string): string[] {
  const errors: string[] = [];
  const agentsMd = readFileSync(join(root, "AGENTS.md"), "utf8");
  const cap = readLimit(agentsMd, "AGENTS.md size");
  const size = Buffer.byteLength(agentsMd, "utf8");
  if (Number.isNaN(cap)) {
    errors.push('context-budget: AGENTS.md Limits has no "AGENTS.md size" row');
  } else if (size > cap) {
    errors.push(`context-budget: AGENTS.md is ${size} bytes, cap ${cap} (AGENTS.md Limits)`);
  }

  for (const path of promptFiles(root)) {
    const lines = readFileSync(join(root, path), "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      if (READS_AGENTS_MD.test(line) && !line.includes("(in context)")) {
        errors.push(
          `context-budget: ${path}:${i + 1}: tells the model to read AGENTS.md, which is already in context; write \`AGENTS.md\` (in context): <sections>`,
        );
      }
    });
  }
  return errors;
}
