import { describe, expect, it } from "vitest";
import { binary, clampReward, fromThreshold, normalize } from "../src/evaluator/index.js";

describe("evaluator helpers", () => {
  it("maps a binary outcome to a reward", () => {
    expect(binary(true)).toBe(1);
    expect(binary(false)).toBe(0);
  });

  it("clamps a score into [0, 1]", () => {
    expect(clampReward(0.5)).toBe(0.5);
    expect(clampReward(-2)).toBe(0);
    expect(clampReward(3)).toBe(1);
    expect(() => clampReward(Number.NaN)).toThrow();
  });

  it("maps a metric to a reward by threshold", () => {
    expect(fromThreshold(4, 4)).toBe(1);
    expect(fromThreshold(3, 4)).toBe(0);
    expect(() => fromThreshold(Number.POSITIVE_INFINITY, 1)).toThrow();
  });

  it("normalizes a metric in a known range", () => {
    expect(normalize(5, 1, 5)).toBe(1);
    expect(normalize(1, 1, 5)).toBe(0);
    expect(normalize(3, 1, 5)).toBeCloseTo(0.5, 10);
    expect(normalize(10, 1, 5)).toBe(1);
    expect(() => normalize(3, 5, 5)).toThrow();
  });
});
