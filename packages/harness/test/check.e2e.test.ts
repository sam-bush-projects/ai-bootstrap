import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { copyRepo, type RepoCopy } from "../src/sandbox.js";

/** Files for a minimal, valid workspace package at packages/tmp-x. */
const VALID_PACKAGE: Record<string, string> = {
  "package.json": `${JSON.stringify(
    {
      name: "tmp-x",
      version: "0.0.0",
      private: true,
      type: "module",
      scripts: { typecheck: "tsc --noEmit", test: "vitest run" },
    },
    null,
    2,
  )}\n`,
  // Written out in Prettier's style, so only the deliberate breakage fails the format step.
  "tsconfig.json": '{\n  "extends": "../../tsconfig.base.json",\n  "include": ["src", "test"]\n}\n',
  // tmp-x has no node_modules of its own, so it loads the guard by relative path.
  "vitest.config.ts": [
    'import { defineConfig } from "vitest/config";',
    "",
    "export default defineConfig({",
    '  test: { setupFiles: ["../test-utils/src/network-guard.ts"] },',
    "});",
    "",
  ].join("\n"),
  "src/index.ts": "export const answer = 42;\n",
  "test/index.test.ts": [
    'import { expect, it } from "vitest";',
    'import { answer } from "../src/index.js";',
    "",
    'it("answers", () => {',
    "  expect(answer).toBe(42);",
    "});",
    "",
  ].join("\n"),
};

function addPackage(repo: RepoCopy, overrides: Record<string, string> = {}): void {
  for (const [path, content] of Object.entries({ ...VALID_PACKAGE, ...overrides })) {
    const full = join(repo.dir, "packages/tmp-x", path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

let repo: RepoCopy | undefined;
afterEach(() => {
  repo?.cleanup();
  repo = undefined;
});

describe("fast-feedback", () => {
  it("AC-1: pnpm check exits 0 on a clean tree", () => {
    repo = copyRepo({ tests: "quick" });
    const result = repo.run("pnpm", ["check"]);
    expect(result.output).toContain("check: test");
    expect(result.status, result.output).toBe(0);
  });

  it("AC-1: a copy for a whole passing check leaves out the slow tests, or all but one", () => {
    const kept = (tests: "all" | "quick" | "one") => {
      repo = copyRepo({ tests });
      const names = readdirSync(join(repo.dir, "packages/harness/test"));
      repo.cleanup();
      return names.filter((name) => name.endsWith(".test.ts") && !name.includes(".e2e."));
    };
    const all = kept("all");
    const quick = kept("quick");
    expect(all.filter((name) => !quick.includes(name))).toEqual([
      "harness-eval-on-request.test.ts",
      "harness-eval.test.ts",
      "pr-queue.test.ts",
      "review-verdicts.test.ts",
    ]);
    expect(kept("one")).toEqual(["test-config.test.ts"]);
  });

  it("AC-2: a format error fails the check, names the file, and later steps do not run", () => {
    repo = copyRepo();
    addPackage(repo, { "src/index.ts": "export const answer   =   42\n" });
    const result = repo.run("pnpm", ["check"]);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain("packages/tmp-x/src/index.ts");
    expect(result.output).not.toContain("check: lint");
    expect(result.output).not.toContain("check: typecheck");
    expect(result.output).not.toContain("check: test");
  });

  it("AC-3: a lint error fails the check, names the file, and typecheck and test do not run", () => {
    repo = copyRepo();
    addPackage(repo, {
      "src/index.ts": "export function answer() {\n  let unused = 1;\n  return 42;\n}\n",
      "test/index.test.ts": VALID_PACKAGE["test/index.test.ts"]!.replace(
        "expect(answer)",
        "expect(answer())",
      ),
    });
    const result = repo.run("pnpm", ["check"]);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain("check: lint");
    expect(result.output).toContain("packages/tmp-x/src/index.ts");
    expect(result.output).not.toContain("check: typecheck");
    expect(result.output).not.toContain("check: test");
  });

  it("AC-4: a type error fails the check, names the file, and test does not run", () => {
    repo = copyRepo();
    addPackage(repo, { "src/index.ts": 'export const answer: number = "forty-two";\n' });
    const result = repo.run("pnpm", ["check"]);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain("check: typecheck");
    expect(result.output).toContain("src/index.ts");
    expect(result.output).toContain("TS2322");
    expect(result.output).not.toContain("check: test");
    // The control for usage-warning AC-7: without --silent, pnpm prints the script line.
    expect(result.output).toContain("$ node scripts/check.mjs");
  });

  it("AC-5: a failing test fails the check and names the test file", () => {
    repo = copyRepo();
    addPackage(repo, {
      "test/index.test.ts": VALID_PACKAGE["test/index.test.ts"]!.replace("toBe(42)", "toBe(43)"),
    });
    const result = repo.run("pnpm", ["check"]);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain("check: test");
    expect(result.output).toContain("test/index.test.ts");
  });

  it("AC-6: a new package under packages/ is checked with no root config edit", () => {
    repo = copyRepo({ tests: "one" });
    addPackage(repo);
    const result = repo.run("pnpm", ["check"]);
    expect(result.status, result.output).toBe(0);
    // Both per-package steps ran in the new package.
    expect(result.output).toMatch(/packages\/tmp-x typecheck/);
    expect(result.output).toMatch(/packages\/tmp-x test/);
  });

  it("AC-7: a commit with a staged file that fails the check is blocked and HEAD is unchanged", () => {
    repo = copyRepo();
    repo.git(["init", "-q"]);
    repo.git(["add", "-A"]);
    repo.git(["commit", "-q", "--no-verify", "-m", "baseline"]);
    const installed = repo.run("pnpm", ["exec", "simple-git-hooks"]);
    expect(installed.status, installed.output).toBe(0);
    const before = repo.git(["rev-parse", "HEAD"]).output.trim();

    addPackage(repo, { "src/index.ts": 'export const answer: number = "forty-two";\n' });
    repo.git(["add", "packages/tmp-x"]);
    const commit = repo.git(["commit", "-m", "broken"]);

    expect(commit.status).not.toBe(0);
    expect(commit.output).toContain("check: typecheck");
    expect(repo.git(["rev-parse", "HEAD"]).output.trim()).toBe(before);
  });
});

describe("usage-warning", () => {
  it("AC-7: pnpm --silent check still shows a type error", () => {
    repo = copyRepo();
    addPackage(repo, { "src/index.ts": 'export const answer: number = "forty-two";\n' });
    const result = repo.run("pnpm", ["--silent", "check"]);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain("TS2322");
    // No script line: the run really was silent.
    expect(result.output).not.toContain("$ node scripts/check.mjs");
  });
});
