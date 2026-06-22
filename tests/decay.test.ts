import { describe, expect, it } from "vitest";
import { decayFactor } from "../src/decay/index.js";

describe("decayFactor", () => {
  it("halves evidence after one half-life", () => {
    expect(decayFactor(1000, 1000)).toBeCloseTo(0.5, 10);
    expect(decayFactor(2000, 1000)).toBeCloseTo(0.25, 10);
  });

  it("returns 1 for non-positive elapsed time", () => {
    expect(decayFactor(0, 1000)).toBe(1);
    expect(decayFactor(-5, 1000)).toBe(1);
  });

  it("rejects a non-positive half-life", () => {
    expect(() => decayFactor(1000, 0)).toThrow();
    expect(() => decayFactor(1000, Number.NaN)).toThrow();
  });
});
