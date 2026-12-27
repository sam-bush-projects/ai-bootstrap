import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { add, double } from "./math.mjs";

it("adds two numbers", () => {
  expect(add(2, 3)).toBe(5);
});

it("AC-2: doubles a number", () => {
  expect(double(4)).toBe(8);
});

it("AC-2: doubles every saved case", () => {
  const cases = join(import.meta.dirname, "cases");
  for (const name of readdirSync(cases)) {
    const saved = JSON.parse(readFileSync(join(cases, name), "utf8"));
    expect(double(saved.in), name).toBe(saved.out);
  }
});
