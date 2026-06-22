import { describe, expect, it } from "vitest";
import {
  BetaPosterior,
  JEFFREYS_PRIOR,
  OPTIMISTIC_PRIOR,
  UNIFORM_PRIOR,
} from "../src/beta/index.js";
import { mulberry32 } from "../src/rng.js";

describe("BetaPosterior", () => {
  it("updates conjugately and exposes moments", () => {
    const posterior = new BetaPosterior(UNIFORM_PRIOR);
    posterior.observe(true);
    posterior.observe(true);
    posterior.observe(false);
    // Beta(3, 2): mean 0.6, strength 5.
    expect(posterior.mean()).toBeCloseTo(0.6, 10);
    expect(posterior.strength()).toBe(5);
    expect(posterior.mode()).toBeCloseTo(2 / 3, 10);
    expect(posterior.variance()).toBeGreaterThan(0);
  });

  it("folds a continuous reward in as fractional evidence", () => {
    const posterior = new BetaPosterior(UNIFORM_PRIOR);
    posterior.observeReward(0.75);
    // Beta(1 + 0.75, 1 + 0.25) = Beta(1.75, 1.25): mean 1.75 / 3.
    expect(posterior.mean()).toBeCloseTo(1.75 / 3, 10);
  });

  it("rejects an out-of-range reward", () => {
    const posterior = new BetaPosterior();
    expect(() => posterior.observeReward(1.5)).toThrow();
    expect(() => posterior.observeReward(-0.1)).toThrow();
  });

  it("computes an exact credible interval that contains the mean", () => {
    const posterior = new BetaPosterior({ alpha: 9, beta: 3 });
    const [lo, hi] = posterior.credibleInterval(0.95);
    expect(lo).toBeLessThan(posterior.mean());
    expect(hi).toBeGreaterThan(posterior.mean());
    expect(lo).toBeGreaterThan(0);
    expect(hi).toBeLessThan(1);
    expect(posterior.cdf(posterior.quantile(0.5))).toBeCloseTo(0.5, 6);
  });

  it("samples within [0, 1] and trends toward the mean", () => {
    const posterior = new BetaPosterior({ alpha: 80, beta: 20 });
    const rnd = mulberry32(1);
    let sum = 0;
    for (let i = 0; i < 500; i += 1) {
      const draw = posterior.sample(rnd);
      expect(draw).toBeGreaterThanOrEqual(0);
      expect(draw).toBeLessThanOrEqual(1);
      sum += draw;
    }
    expect(sum / 500).toBeCloseTo(0.8, 1);
  });

  it("decays evidence toward the prior", () => {
    const posterior = new BetaPosterior(UNIFORM_PRIOR);
    for (let i = 0; i < 20; i += 1) posterior.observe(true);
    const before = posterior.mean();
    posterior.decayToward(0.5);
    expect(posterior.mean()).toBeLessThan(before);
    posterior.decayToward(0);
    expect(posterior.mean()).toBeCloseTo(0.5, 10);
  });

  it("validates priors, snapshots, and factors", () => {
    expect(() => new BetaPosterior({ alpha: 0, beta: 1 })).toThrow();
    expect(() => BetaPosterior.fromSnapshot({ alpha: -1, beta: 1 })).toThrow();
    expect(() => new BetaPosterior().decayToward(2)).toThrow();
    expect(() => new BetaPosterior().credibleInterval(1)).toThrow();
    expect(() => new BetaPosterior().observe(true, -1)).toThrow();
    const restored = BetaPosterior.fromSnapshot({ alpha: 4, beta: 2 });
    expect(restored.snapshot()).toEqual({ alpha: 4, beta: 2 });
  });

  it("ships uniform, Jeffreys, and optimistic priors", () => {
    expect(new BetaPosterior(UNIFORM_PRIOR).mean()).toBeCloseTo(0.5, 10);
    expect(new BetaPosterior(JEFFREYS_PRIOR).mean()).toBeCloseTo(0.5, 10);
    expect(new BetaPosterior(OPTIMISTIC_PRIOR).mean()).toBeCloseTo(0.8, 10);
  });
});
