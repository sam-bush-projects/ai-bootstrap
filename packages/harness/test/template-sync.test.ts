import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { cleanEnv } from "@ai-bootstrap/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { repoRoot } from "../src/repo.js";

const fixturesDir = join(import.meta.dirname, "fixtures/template-sync");
const fixture = (name: string) => join(fixturesDir, name);
const script = join(repoRoot, "scripts/template-sync.mjs");
const UPSTREAM = "sam-bush-projects/ai-bootstrap";
const REPO = "sam-bush-projects/job-alerts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * A project directory with `docs/template-sync.md` (when `ledger` is given) and
 * a fake `gh` on PATH that logs each call's arguments, one JSON array per line.
 * The fake prints `[]`, or fails when `ghFails` is set.
 */
function project(ledger: string | undefined, ghFails = false) {
  const dir = mkdtempSync(join(tmpdir(), "template-sync-"));
  dirs.push(dir);
  if (ledger !== undefined) {
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, "docs/template-sync.md"), ledger);
  }
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const log = join(dir, "gh.log");
  const fake = join(bin, "gh");
  writeFileSync(
    fake,
    [
      `#!${process.execPath}`,
      `require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n");`,
      ghFails
        ? `process.stderr.write("HTTP 403: Resource not accessible\\n"); process.exit(1);`
        : `process.stdout.write("[]");`,
    ].join("\n"),
  );
  chmodSync(fake, 0o755);
  const calls = (): string[][] =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as string[])
      : [];
  return { dir, bin, calls };
}

function run(p: ReturnType<typeof project>, args: string[]) {
  const env = cleanEnv();
  env.PATH = `${p.bin}${delimiter}${env.PATH ?? ""}`;
  delete env.GITHUB_REPOSITORY;
  return spawnSync(process.execPath, [script, ...args], { cwd: p.dir, env, encoding: "utf8" });
}

const detail = (r: ReturnType<typeof run>) =>
  `status: ${r.status}\nstdout: ${JSON.stringify(r.stdout)}\nstderr: ${JSON.stringify(r.stderr)}`;

const ledger = readFileSync(fixture("ledger.md"), "utf8");

/** Checks a failed run: exit 1, one stderr line starting `template-sync:`, no gh write. */
function expectError(p: ReturnType<typeof project>, r: ReturnType<typeof run>, pattern: RegExp) {
  expect(r.status, detail(r)).toBe(1);
  const lines = r.stderr.split(/\r?\n/).filter((l) => l.trim() !== "");
  expect(lines, detail(r)).toHaveLength(1);
  expect(lines[0], detail(r)).toMatch(/^template-sync: /);
  expect(lines[0], detail(r)).toMatch(pattern);
  const writes = p.calls().filter((c) => c.includes("POST"));
  expect(writes, "no gh write").toEqual([]);
}

describe("template-sync", () => {
  it("AC-1: lists only template PRs merged since the ledger date that have no row, with no gh write", () => {
    const p = project(ledger);
    const r = run(p, ["--repo", REPO, "--input", fixture("input.json")]);
    expect(r.status, detail(r)).toBe(0);
    expect(r.stdout).toContain("#41");
    expect(r.stdout).toContain("Add the slice-size cap");
    expect(r.stdout).toContain("2026-12-15");
    expect(r.stdout).toContain(`https://github.com/${UPSTREAM}/pull/41`);
    for (const n of [37, 38, 39, 40]) {
      expect(r.stdout, `#${n} is not listed`).not.toMatch(new RegExp(`#${n}\\b`));
    }
    expect(p.calls(), "no gh call with --input").toEqual([]);
  });

  it("AC-3: with no ledger it prints a notice, exits 0 and calls no gh", () => {
    const p = project(undefined);
    const r = run(p, []);
    expect(r.status, detail(r)).toBe(0);
    expect(r.stdout).toContain("template-sync: no ledger at docs/template-sync.md, nothing to do");
    expect(p.calls()).toEqual([]);
  });

  describe("AC-4: a bad ledger or a failed gh call is one error line and exit 1", () => {
    const cases: Array<[string, string, RegExp]> = [
      ["no Upstream line", ledger.replace(/^Upstream:.*$/m, ""), /Upstream/],
      ["a Since that is not a date", ledger.replace("Since: 2026-12-13", "Since: soon"), /Since/],
      [
        "an impossible Since date",
        ledger.replace("Since: 2026-12-13", "Since: 2026-02-30"),
        /Since/,
      ],
      ["an unknown status", ledger.replace("| skipped |", "| maybe   |"), /maybe/],
    ];
    for (const [name, text, pattern] of cases) {
      it(`AC-4: ${name}`, () => {
        const p = project(text);
        const r = run(p, ["--repo", REPO, "--input", fixture("input.json")]);
        expectError(p, r, pattern);
      });
    }

    it("AC-4: a gh call that fails", () => {
      const p = project(ledger, true);
      const r = run(p, ["--repo", REPO]);
      expectError(p, r, /gh api repos\/sam-bush-projects\/ai-bootstrap failed/);
    });

    it("AC-4: an unknown flag", () => {
      const p = project(ledger);
      const r = run(p, ["--nope"]);
      expectError(p, r, /--nope/);
    });
  });
});
