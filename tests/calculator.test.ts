import { describe, expect, it } from "vitest";
import { estimateAcceleration } from "../src/calculator/index.js";
import { BayesDecideError } from "../src/errors.js";

describe("acceleration calculator", () => {
  it("shows the bandit beating a uniform A/B test on regret and allocation", () => {
    const result = estimateAcceleration({
      trueRates: [0.4, 0.5, 0.6, 0.7],
      queries: 2000,
      seed: 1,
    });
    expect(result.variants).toBe(4);
    expect(result.trueBest).toBe("variant-D");
    expect(result.regretReduction).toBeGreaterThan(0.5);
    expect(result.adaptive.regret).toBeLessThan(result.uniform.regret);
    expect(result.adaptive.bestVariantShare).toBeGreaterThan(result.uniform.bestVariantShare);
  });

  it("is deterministic for a fixed seed", () => {
    const config = { trueRates: [0.3, 0.8], queries: 500, seed: 7 };
    expect(estimateAcceleration(config)).toEqual(estimateAcceleration(config));
  });

  it("honors custom labels", () => {
    const result = estimateAcceleration({
      trueRates: [0.2, 0.9],
      queries: 300,
      seed: 2,
      labels: ["concise", "verbose"],
    });
    expect(result.trueBest).toBe("verbose");
  });

  it("rejects malformed configuration", () => {
    expect(() => estimateAcceleration({ trueRates: [0.5] })).toThrow(BayesDecideError);
    expect(() => estimateAcceleration({ trueRates: [0.5, 1.5] })).toThrow();
    expect(() => estimateAcceleration({ trueRates: [0.5, 0.6], queries: 0 })).toThrow();
  });
});
