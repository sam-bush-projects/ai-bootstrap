import { expect, it } from "vitest";
import { add } from "./math.mjs";

it("adds two numbers", () => {
  expect(add(2, 3)).toBe(5);
});
