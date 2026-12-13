import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

const SCRIPT = join(repoRoot, "scripts/slice-size.mjs");

/** `n` distinct lines, each ending in a newline. */
const lines = (n: number, prefix = "line") =>
  Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`).join("\n") + "\n";

describe("vertical-slices", () => {
  const tmpDirs: string[] = [];
  afterEach(() => {
    for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /**
   * A temp SHA-256 git repo whose base commit (tagged `base`) holds a copy of the real
   * AGENTS.md (for the Limits budget), docs/specs/README.md and docs/specs/_template.md.
   */
  function makeRepo() {
    const dir = mkdtempSync(join(tmpdir(), "slice-size-"));
    tmpDirs.push(dir);
    const git = (...args: string[]): string => {
      const r = spawnSync(
        "git",
        [
          "-c",
          "user.name=harness",
          "-c",
          "user.email=harness@example.invalid",
          "-c",
          "commit.gpgsign=false",
          "-c",
          "tag.gpgsign=false",
          ...args,
        ],
        { cwd: dir, env: cleanEnv(), encoding: "utf8" },
      );
      expect(r.status, `git ${args.join(" ")}: ${r.stderr}`).toBe(0);
      return r.stdout.trim();
    };
    const write = (path: string, text: string) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    git("init", "-q", "-b", "main", "--object-format=sha256");
    copyFileSync(join(repoRoot, "AGENTS.md"), join(dir, "AGENTS.md"));
    write("docs/specs/README.md", "# Specs\n");
    write("docs/specs/_template.md", "# Template\n");
    git("add", "AGENTS.md", "docs/specs/README.md", "docs/specs/_template.md");
    git("commit", "-q", "--no-verify", "-m", "base");
    git("tag", "base");
    return { dir, git, write };
  }

  const sliceSize = (dir: string, base = "base") => {
    expect(existsSync(SCRIPT), "scripts/slice-size.mjs exists").toBe(true);
    return spawnSync(process.execPath, [SCRIPT, "--base", base], {
      cwd: dir,
      env: cleanEnv(),
      encoding: "utf8",
    });
  };

  it("AC-7: 50 source lines count; a 3,000-line pnpm-lock.yaml and a 500-line test/fixtures/ file do not; exit 0", () => {
    const { dir, git, write } = makeRepo();
    write("src/a.ts", lines(50, "export const a ="));
    write("pnpm-lock.yaml", lines(3000, "lock:"));
    write("packages/x/test/fixtures/big.json", lines(500, '"fixture":'));
    git("add", "src/a.ts", "pnpm-lock.yaml", "packages/x/test/fixtures/big.json");

    const r = sliceSize(dir);
    expect(r.stderr, "no stderr").toBe("");
    expect(r.stdout).toBe("slice-size: 50 core lines (budget 400), specs touched: none\n");
    expect(r.status, "exit code").toBe(0);
  });

  it("AC-7: a 450-line source change is over the budget of 400; exit 1", () => {
    const { dir, git, write } = makeRepo();
    write("src/a.ts", lines(450, "export const a ="));
    git("add", "src/a.ts");

    const r = sliceSize(dir);
    expect(r.stdout).toBe("slice-size: 450 core lines (budget 400), specs touched: none\n");
    expect(r.status, "exit code").toBe(1);
  });

  it("AC-7: changes to two spec files exit 1 and name both", () => {
    const { dir, git, write } = makeRepo();
    write("docs/specs/a.md", lines(5, "a"));
    write("docs/specs/b.md", lines(5, "b"));
    git("add", "docs/specs/a.md", "docs/specs/b.md");

    const r = sliceSize(dir);
    expect(r.stdout, "one stdout line").toMatch(
      /^slice-size: 10 core lines \(budget 400\), specs touched: .+\n$/,
    );
    expect(r.stdout, "names a.md").toContain("a.md");
    expect(r.stdout, "names b.md").toContain("b.md");
    expect(r.status, "exit code").toBe(1);
  });

  it("AC-7: a base ref that does not exist gives one slice-size: line on stderr, nothing on stdout, exit 2", () => {
    const { dir } = makeRepo();
    const r = sliceSize(dir, "no-such-ref");
    expect(r.stdout, "no stdout").toBe("");
    const errLines = r.stderr.trimEnd().split("\n");
    expect(errLines, `exactly one stderr line: ${r.stderr}`).toHaveLength(1);
    expect(errLines[0]).toMatch(/^slice-size: /);
    expect(r.status, "exit code").toBe(2);
  });

  it("AC-7: an untracked (never git-added) 30-line new file is counted", () => {
    const { dir, write } = makeRepo();
    write("src/new.ts", lines(30, "export const n ="));

    const r = sliceSize(dir);
    expect(r.stdout).toBe("slice-size: 30 core lines (budget 400), specs touched: none\n");
    expect(r.status, "exit code").toBe(0);
  });

  it("AC-7: changes to docs/specs/README.md and docs/specs/_template.md do not count as touching a spec", () => {
    const { dir, write } = makeRepo();
    write("docs/specs/README.md", "# Specs\n\nIndex.\n");
    write("docs/specs/_template.md", "# Template\n\nBody.\n");

    const r = sliceSize(dir);
    expect(r.stdout).toBe("slice-size: 4 core lines (budget 400), specs touched: none\n");
    expect(r.status, "exit code").toBe(0);
  });
});
