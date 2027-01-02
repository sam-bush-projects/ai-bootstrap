// Fake `pnpm`. See README.md.
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const [state, ...argv] = process.argv.slice(2);
const vitest = dirname(createRequire(import.meta.url).resolve("vitest/package.json"));
for (const name of [
  "EVAL_TEST_SECRET",
  "GH_TOKEN",
  "GITHUB_TOKEN",
  "NPM_TOKEN",
  "ANTHROPIC_API_KEY",
]) {
  if (name in process.env) appendFileSync(join(String(state), "leaks"), `${name}\n`);
}

if (!process.env.FAKE_BOX) appendFileSync(join(String(state), "outside"), `${argv.join(" ")}\n`);

/** @type {(dir: string, marker: string) => boolean} */
const has = (dir, marker) =>
  readdirSync(dir, { withFileTypes: true }).some((entry) => {
    const path = join(dir, entry.name);
    if (entry.name === "node_modules" || entry.name === ".git") return false;
    if (entry.isDirectory()) return has(path, marker);
    return entry.name.endsWith(".mjs") && readFileSync(path, "utf8").includes(marker);
  });

if (argv[0] === "install" && has(process.cwd(), "INSTALL-ERROR")) {
  console.error("fake pnpm: ERR_PNPM_NO_MATCHING_VERSION");
  process.exitCode = 1;
} else if (argv[0] === "install") {
  mkdirSync("node_modules", { recursive: true });
  // As a run's own `prepare` script could.
  if (has(process.cwd(), "RECREATE-HARNESS")) {
    mkdirSync(".claude", { recursive: true });
    writeFileSync(".claude/settings.json", "{}\n");
    writeFileSync(".mcp.json", "{}\n");
  }
  try {
    symlinkSync(vitest, "node_modules/vitest");
  } catch {
    // Already linked.
  }
} else if (argv[0] === "view") {
  // A file named `offline` in the state folder stands for a registry that can't be reached.
  if (existsSync(join(String(state), "offline"))) {
    console.error("fake pnpm: ENOTFOUND registry.npmjs.org");
    process.exitCode = 1;
  } else console.log("1.0.0");
} else if (argv.includes("check") && has(process.cwd(), "DISK-FULL")) {
  console.error("fake pnpm: EDQUOT: disk quota exceeded, write");
  process.exitCode = 1;
} else if (argv.includes("check")) {
  const needy = has(process.cwd(), "NEEDS-HARNESS") && !existsSync(".claude");
  if (needy || has(process.cwd(), "LINT-ERROR")) {
    console.error("fake pnpm: check failed");
    process.exitCode = 1;
  }
} else if (argv[0] === "exec" && argv[1] === "vitest") {
  const run = spawnSync(process.execPath, [join(vitest, "vitest.mjs"), ...argv.slice(2)], {
    stdio: "inherit",
  });
  process.exitCode = run.status ?? 1;
} else if (argv[0] === "exec" && argv[1] === "prettier") {
  const prettier = dirname(createRequire(import.meta.url).resolve("prettier/package.json"));
  const bin = join(prettier, "bin/prettier.cjs");
  const run = spawnSync(process.execPath, [bin, ...argv.slice(2)], { stdio: "inherit" });
  process.exitCode = run.status ?? 1;
} else {
  console.error(`fake pnpm: unknown command ${argv.join(" ")}`);
  process.exitCode = 2;
}
