// Fake `pnpm`. See README.md.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const argv = process.argv.slice(2);
const vitest = dirname(createRequire(import.meta.url).resolve("vitest/package.json"));

/** @type {(dir: string) => boolean} */
const lintError = (dir) =>
  readdirSync(dir, { withFileTypes: true }).some((entry) => {
    const path = join(dir, entry.name);
    if (entry.name === "node_modules" || entry.name === ".git") return false;
    if (entry.isDirectory()) return lintError(path);
    return entry.name.endsWith(".mjs") && readFileSync(path, "utf8").includes("LINT-ERROR");
  });

if (argv[0] === "install") {
  mkdirSync("node_modules", { recursive: true });
  try {
    symlinkSync(vitest, "node_modules/vitest");
  } catch {
    // Already linked.
  }
} else if (argv.includes("check")) {
  process.exitCode = lintError(process.cwd()) ? 1 : 0;
} else if (argv[0] === "exec" && argv[1] === "vitest") {
  const run = spawnSync(process.execPath, [join(vitest, "vitest.mjs"), ...argv.slice(2)], {
    stdio: "inherit",
  });
  process.exitCode = run.status ?? 1;
} else {
  console.error(`fake pnpm: unknown command ${argv.join(" ")}`);
  process.exitCode = 2;
}
