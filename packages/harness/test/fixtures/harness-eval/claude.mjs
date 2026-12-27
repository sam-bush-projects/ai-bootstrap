// Fake `claude`. See README.md.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const argv = process.argv.slice(2);
const dir = String(process.env.CLAUDE_CONFIG_DIR);
const log = join(dir, "log.jsonl");
let index = 0;
try {
  index = readFileSync(log, "utf8").split("\n").filter(Boolean).length;
} catch {
  // The first session: no log yet.
}
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(ANTHROPIC_API_KEY|CLAUDE_CODE_DISABLE_AUTO_MEMORY|GH_TOKEN|GITHUB_TOKEN|NPM_TOKEN|GIT_CONFIG_GLOBAL|EVAL_TEST_SECRET)$/.test(
      key,
    ),
  ),
);
appendFileSync(log, `${JSON.stringify({ argv, cwd: process.cwd(), env })}\n`);
const step = JSON.parse(readFileSync(join(dir, "steps.json"), "utf8"))[index];
cpSync(process.cwd(), join(dir, `snap-${index}`), {
  recursive: true,
  filter: (source) => basename(source) !== "node_modules",
});

const right = readFileSync(join(import.meta.dirname, "merged/app/math.mjs"), "utf8");
const code = {
  wrong: right.replace("value * 2", "value * 2 + 1"),
  breaks: `// LINT-ERROR\n${right.replace("a + b", "a - b")}`,
  install: `// INSTALL-ERROR\n${right}`,
  load: "export const add = (\n",
};
const config = [
  "user.name=fake",
  "user.email=fake@example.invalid",
  "commit.gpgsign=false",
  "core.hooksPath=/dev/null",
].flatMap((entry) => ["-c", entry]);
// `breaks` works and commits in its own worktree, as agents are told to: HEAD here stays put.
const tree = step === "breaks" ? ".claude/worktrees/x" : ".";
if (step === "breaks") execFileSync("git", [...config, "worktree", "add", "-q", "-b", "x", tree]);
writeFileSync(join(tree, "app/math.mjs"), code[/** @type {keyof typeof code} */ (step)] ?? right);
// `vitest` breaks Vitest's start.
const extra = step === "vitest" ? ["vitest.config.mjs"] : [];
for (const file of extra) writeFileSync(file, 'throw new Error("broken config");\n');
if (step === "good") {
  // Its own fixture folder: the hidden test fails if this one survives.
  mkdirSync("app/cases", { recursive: true });
  writeFileSync("app/cases/extra.json", '{ "in": 1, "out": 99 }\n');
}
// `none` leaves a correct change uncommitted.
if (step !== "none") {
  execFileSync("git", ["-C", tree, "add", "-A", "app", ...extra]);
  execFileSync("git", ["-C", tree, ...config, "commit", "-qm", "feat: double"]);
}

/** @type {(n: number) => object} */
const usage = (n) => ({
  inputTokens: n,
  outputTokens: 2 * n,
  cacheReadInputTokens: 3 * n,
  cacheCreationInputTokens: 4 * n,
});
for (const event of [
  { type: "system", subtype: "init", model: argv[argv.indexOf("--model") + 1] },
  {
    type: "result",
    subtype: "success",
    is_error: false,
    total_cost_usd: 1.25,
    modelUsage: { "main-model": usage(100), "agent-model": usage(7) },
    permission_denials: [{ tool_name: "WebFetch", tool_input: {} }],
  },
])
  console.log(JSON.stringify(event));
