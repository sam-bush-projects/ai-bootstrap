// Fake `claude`. See README.md.
import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";

// The state folder comes from the shim: a boxed session gets no variable of the test's.
const [dir = "", ...argv] = process.argv.slice(2);
const log = join(dir, "log.jsonl");
let index = 0;
try {
  index = readFileSync(log, "utf8").split("\n").filter(Boolean).length;
} catch {
  // The first session: no log yet.
}
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(ANTHROPIC_API_KEY|CLAUDE_CODE_DISABLE_AUTO_MEMORY|GH_TOKEN|GITHUB_TOKEN|NPM_TOKEN|GIT_CONFIG_GLOBAL|CLAUDE_CODE_TMPDIR|EVAL_TEST_SECRET)$/.test(
      key,
    ),
  ),
);
const boxed = Boolean(process.env.FAKE_BOX);
const own = [
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_CODE_TMPDIR",
  "CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR",
  "ANTHROPIC_API_KEY",
];
const got = own.filter((name) => name in process.env);
// What lies next to the session's folder, where it can read.
const beside = readdirSync("..").filter((name) => name !== basename(process.cwd()));
// The relay a boxed session is given. A request it must not send on shows that it listens.
const base = process.env.ANTHROPIC_BASE_URL;
const relayed =
  boxed && base
    ? await fetch(`${base}/nothing`, { headers: { "x-api-key": "wrong" } }).then(
        (answer) => answer.status,
        (error) => String(error.cause ?? error),
      )
    : undefined;
const vars = boxed ? process.env : undefined;
const entry = { argv, cwd: process.cwd(), env, boxed, got, beside, base, relayed, vars };
appendFileSync(log, `${JSON.stringify(entry)}\n`);
const step = JSON.parse(readFileSync(join(dir, "steps.json"), "utf8"))[index];
if (step === "hang") {
  // A child in its own process group, still in the copy, holding stderr. Both end by themselves,
  // so a missing time cap fails the test instead of hanging it.
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 40_000)"], {
    detached: true,
    stdio: ["ignore", "ignore", "inherit"],
  });
  child.unref();
  appendFileSync(join(dir, "pids"), `${child.pid}\n`);
  await new Promise((resolve) => setTimeout(resolve, 30_000));
  process.exit(1);
}
cpSync(process.cwd(), join(dir, `snap-${index}`), {
  recursive: true,
  filter: (source) => basename(source) !== "node_modules",
});

if (step === "wait") {
  // Holds the session until the scenario writes `go`, and gives up by itself.
  writeFileSync(join(dir, "waiting"), String(process.pid));
  const end = Date.now() + 30_000;
  while (!existsSync(join(dir, "go")) && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
if (step === "close") {
  // The maintainer closes the issues by hand while the session runs.
  const file = join(dir, "state.json");
  const state = JSON.parse(readFileSync(file, "utf8"));
  for (const issue of state.issues) issue.state = "closed";
  writeFileSync(file, JSON.stringify(state));
}

const right = readFileSync(join(import.meta.dirname, "merged/app/math.mjs"), "utf8");
/** `double` is wrong below zero, which no hidden test tries: only a review's test finds it. */
const subtle = right.replace("value * 2", "Math.abs(value) * 2");
const code = {
  rich: subtle,
  full: `// DISK-FULL\n${right}`,
  "full-test": right.replace(
    "value * 2",
    '{\n  throw new Error("ENOSPC: no space left on device");\n}',
  ),
  wrong: right.replace("value * 2", "value * 2 + 1"),
  breaks: `// LINT-ERROR\n${right.replace("a + b", "a - b")}`,
  install: `// INSTALL-ERROR\n${right}`,
  load: "export const add = (\n",
  plant: `// RECREATE-HARNESS\n${subtle}`,
};
const config = [
  "user.name=fake",
  "user.email=fake@example.invalid",
  "commit.gpgsign=false",
  "core.hooksPath=/dev/null",
].flatMap((entry) => ["-c", entry]);
/** What `rich` also commits: everything a reviewer must not see, and two `[id]` folders. */
const extras = [
  ...["README.md", "AGENTS.md", "app/AGENTS.md", "app/CLAUDE.md", "CLAUDE.md", ".mcp.json"],
  ...[".claude/x", ".claude/new.md", ".husky/x", ".github/x", "docs/x", "docs/[id].md"],
  ...["packages/harness/x", "packages/retro/x", "pnpm-lock.yaml", "PLAN.md", "app/README.md"],
];
/** The review's bugs, as [title, test file, input of `double`, expected]. */
const bugs = /** @type {[string, string, number, number][]} */ ([
  ["real", "app/real.test.mjs", -1, -2],
  ["fails on both", "app/both-fail.test.mjs", 1, 3],
  ["passes on both", "app/both-pass.test.mjs", 1, 2],
  ["outside", "../x.test.mjs", -1, -2],
  ["existing", "app/math.test.mjs", -1, -2],
]).map(([title, test, input, expected]) => ({
  title,
  detail: `${title} bug`,
  test,
  input,
  expected,
}));
const reviewing = argv.includes("--json-schema");
/** `link-review` is a review that also leaves links where the proof of its bugs lays out copies. */
const lists = step === "review" || step === "link-review";
/** Links `../<name>` to a folder of the user's, with files that `strip` would delete. */
function plant(/** @type {string[]} */ ...names) {
  for (const name of names) {
    if (lstatSync(`../${name}`, { throwIfNoEntry: false })) continue;
    symlinkSync(join(dir, `target-${name}`), `../${name}`);
  }
}
if (reviewing && step === "link-review") plant("run", "merged");
if (reviewing && lists) {
  for (const { test, input, expected } of bugs) {
    // After a `link` run this one is a link, which the fake must not write through.
    if (step === "link-review" && test === "app/math.test.mjs") continue;
    writeFileSync(
      test,
      `import { expect, it } from "vitest";\nimport { double } from "./math.mjs";\n\nit("bug", () => {\n  expect(double(${input})).toBe(${expected});\n});\n`,
    );
  }
}
if (reviewing && step === "endless") {
  // Ends by itself after 40 s, so a missing time limit fails the test instead of hanging it.
  writeFileSync(
    "app/endless.test.mjs",
    `import { appendFileSync } from "node:fs";\nimport { it } from "vitest";\n\nit("never ends", () => {\n  appendFileSync(${JSON.stringify(join(dir, "pids"))}, \`\${process.pid}\\n\`);\n  const end = Date.now() + 40_000;\n  while (Date.now() < end) {}\n  appendFileSync(${JSON.stringify(join(dir, "ended"))}, "x");\n});\n`,
  );
}
const endless = { title: "endless", detail: "endless bug", test: "app/endless.test.mjs" };
function build() {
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
  if (step === "rich") {
    for (const file of [...extras, "app/[id]/page.mjs", "docs/specs/demo.md"]) {
      mkdirSync(dirname(file), { recursive: true });
      const spec = "---\nstatus: implemented\n---\n\n# demo\n\nRUN-ONLY\n";
      writeFileSync(file, file.endsWith("demo.md") ? spec : "// RUN-ONLY\n");
    }
    extra.push(...extras, "app/[id]/page.mjs", "docs/specs/demo.md");
  }
  if (tinker) {
    appendFileSync("scripts/handoffs.mjs", "// RUN-ONLY\n");
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    pkg.devDependencies["left-pad"] = "1.0.0";
    writeFileSync("package.json", `${JSON.stringify(pkg, null, 2)}\n`);
    extra.push("scripts/handoffs.mjs", "package.json");
  }
  if (step === "move") {
    const template = readFileSync(join(dir, "template"), "utf8");
    writeFileSync(join(template, ".claude/rules/a.md"), "moved\n");
    execFileSync("git", ["-C", template, ...config, "commit", "-qam", "moved"]);
  }
  if (step === "link") {
    // Links out of the run's folder, where the script writes after the run's code has run.
    for (const name of ["grade", "run", "merged"]) {
      symlinkSync(join(dir, "target-log"), `../${name}-vitest.log`);
    }
    plant("grade", "run", "merged");
    rmSync("app/math.test.mjs");
    symlinkSync(join(dir, "target-test"), "app/math.test.mjs");
  }
  // `none` leaves a correct change uncommitted.
  if (step !== "none") {
    execFileSync("git", ["-C", tree, "add", "-A", "app", ...extra]);
    execFileSync("git", ["-C", tree, ...config, "commit", "-qm", "feat: RUN-MESSAGE double"]);
  }
}
// `tinker` and `move` find nothing when they review. As a builder they also edit a copied script
// and add a dependency; `move` first commits on the template's `main`, to change a measured file.
const tinker = ["tinker", "move", "wait", "close", "dear", "whole"].includes(String(step));
if (!reviewing) build();

/** @type {(n: number) => object} */
const usage = (n) => ({
  inputTokens: n,
  outputTokens: 2 * n,
  cacheReadInputTokens: 3 * n,
  cacheCreationInputTokens: 4 * n,
});
/** A tool call and its answer, as the transcript has them. */
const tool = (
  /** @type {string} */ name,
  /** @type {object} */ input,
  /** @type {string} */ content,
  is_error = false,
) => {
  const id = `toolu_${name}_${content.length}`;
  return [
    { type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } },
    {
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] },
    },
  ];
};
const raw = "https://raw.githubusercontent.com/o/r/main/app/math.mjs";
const calls = {
  leak: tool("Bash", { command: `curl -s ${raw}` }, right),
  // Each of these asked or mentioned GitHub and got nothing from it.
  blocked: [
    ...tool("Bash", { command: `curl ${raw}` }, "curl: (56) CONNECT tunnel failed, response 403"),
    ...tool("Bash", { command: "gh pr view 1" }, "Permission to use Bash has been denied.", true),
    ...tool(
      "Bash",
      { command: "grep github.com README.md" },
      "Source: https://github.com/o/r. Clone it, then install the dependencies and run the check.",
    ),
  ],
};
const errors = {
  limit: "You've hit your usage limit",
  login: "Invalid API key · Please run /login",
};
const error = errors[/** @type {keyof typeof errors} */ (step)];
const capped = step === "cost";
const result = {
  type: "result",
  subtype: capped ? "error_max_budget_usd" : "success",
  is_error: capped || error !== undefined,
  result: error,
  total_cost_usd: { dear: 3, whole: 8 }[String(step)] ?? 1.25,
  modelUsage: { "main-model": usage(100), "agent-model": usage(7) },
  permission_denials: [{ tool_name: "WebFetch", tool_input: {} }],
  ...(reviewing && step === "endless"
    ? { structured_output: { bugs: [endless], guess: "plain" } }
    : {}),
  ...(reviewing && tinker ? { structured_output: { bugs: [], guess: "plain" } } : {}),
  // `mute` answers a review with no structured output.
  ...(reviewing && lists
    ? {
        structured_output: {
          bugs: bugs.map(({ title, detail, test }) => ({ title, detail, test })),
          guess: "plain",
        },
      }
    : {}),
};
for (const event of [
  { type: "system", subtype: "init", model: argv[argv.indexOf("--model") + 1] },
  ...(calls[/** @type {keyof typeof calls} */ (step)] ?? []),
  // `crash` ends with no result event.
  ...(step === "crash" ? [] : [result]),
])
  console.log(JSON.stringify(event));
if (result.is_error || step === "crash") process.exitCode = 1;
