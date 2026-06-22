import { describe, expect, it } from "vitest";
import { leadingArm, probabilityBest } from "../src/bestarm/index.js";
import { BetaPosterior } from "../src/beta/index.js";
import { mulberry32 } from "../src/rng.js";

describe("best-arm identification", () => {
  it("estimates probability of best, summing to one", () => {
    const posteriors = new Map([
      ["a", new BetaPosterior({ alpha: 20, beta: 80 })],
      ["b", new BetaPosterior({ alpha: 80, beta: 20 })],
    ]);
    const pBest = probabilityBest(posteriors, mulberry32(1), 4000);
    expect((pBest.get("b") as number) + (pBest.get("a") as number)).toBeCloseTo(1, 10);
    expect(pBest.get("b")).toBeGreaterThan(0.95);
  });

  it("identifies the leading arm by mean", () => {
    const posteriors = new Map([
      ["a", new BetaPosterior({ alpha: 5, beta: 5 })],
      ["b", new BetaPosterior({ alpha: 9, beta: 1 })],
    ]);
    expect(leadingArm(posteriors)).toBe("b");
    expect(leadingArm(new Map())).toBeNull();
  });

  it("returns zeros for an empty set or zero draws", () => {
    expect(probabilityBest(new Map(), mulberry32(1)).size).toBe(0);
    const one = new Map([["a", new BetaPosterior()]]);
    expect(probabilityBest(one, mulberry32(1), 0).get("a")).toBe(0);
  });
});
