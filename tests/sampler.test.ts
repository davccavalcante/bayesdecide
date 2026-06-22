import { describe, expect, it } from "vitest";
import { BetaPosterior } from "../src/beta/index.js";
import { mulberry32 } from "../src/rng.js";
import { ThompsonSampler } from "../src/sampler/index.js";

describe("ThompsonSampler", () => {
  it("greedily picks the highest posterior mean", () => {
    const sampler = new ThompsonSampler("greedy");
    const posteriors = new Map([
      ["a", new BetaPosterior({ alpha: 2, beta: 8 })],
      ["b", new BetaPosterior({ alpha: 8, beta: 2 })],
    ]);
    const choice = sampler.select(posteriors, mulberry32(1));
    expect(choice.variant).toBe("b");
    expect(choice.sampledReward).toBeCloseTo(0.8, 10);
  });

  it("thompson favors the better arm but still explores", () => {
    const sampler = new ThompsonSampler("thompson");
    const posteriors = new Map([
      ["a", new BetaPosterior({ alpha: 4, beta: 6 })],
      ["b", new BetaPosterior({ alpha: 6, beta: 4 })],
    ]);
    const rnd = mulberry32(2);
    const wins: Record<string, number> = { a: 0, b: 0 };
    for (let i = 0; i < 400; i += 1) {
      const variant = sampler.select(posteriors, rnd).variant;
      wins[variant] = (wins[variant] ?? 0) + 1;
    }
    expect(wins["b"] as number).toBeGreaterThan(wins["a"] as number);
    expect(wins["a"] as number).toBeGreaterThan(0);
  });

  it("throws when there are no candidates", () => {
    const sampler = new ThompsonSampler();
    expect(() => sampler.select(new Map(), mulberry32(1))).toThrow();
  });
});
