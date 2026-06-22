import { describe, expect, it } from "vitest";
import { BayesDecideError } from "../src/errors.js";
import { NORMAL_PRIOR, NormalPosterior } from "../src/normal/index.js";
import { mulberry32 } from "../src/rng.js";

describe("NormalPosterior", () => {
  it("tracks the mean of a continuous reward via the conjugate update", () => {
    const posterior = new NormalPosterior();
    for (const value of [10, 12, 11, 13, 9, 11, 10, 12]) posterior.observe(value);
    expect(posterior.trials).toBe(8);
    // The posterior mean lies between the weak prior mean (0) and the sample
    // mean (11), close to the sample mean once enough evidence accrues.
    expect(posterior.mean()).toBeGreaterThan(9.5);
    expect(posterior.mean()).toBeLessThan(11);
  });

  it("pulls the posterior mean toward a strong prior when evidence is thin", () => {
    const strongPrior = { mean: 100, pseudoCount: 50, shape: 2, scale: 1 };
    const posterior = new NormalPosterior(strongPrior);
    posterior.observe(0);
    // One observation cannot overturn fifty pseudo-observations at 100.
    expect(posterior.mean()).toBeGreaterThan(95);
  });

  it("shrinks the variance of the mean as evidence accrues", () => {
    const few = new NormalPosterior();
    for (const value of [4, 6, 5]) few.observe(value);
    const many = new NormalPosterior();
    for (let i = 0; i < 200; i += 1) many.observe(5 + ((i % 3) - 1));
    expect(many.variance()).toBeLessThan(few.variance());
    expect(Number.isFinite(many.variance())).toBe(true);
  });

  it("reports infinite variance until the shape clears one", () => {
    const posterior = new NormalPosterior({ mean: 0, pseudoCount: 1, shape: 0.5, scale: 1 });
    expect(posterior.variance()).toBe(Number.POSITIVE_INFINITY);
  });

  it("grows its strength with each observation", () => {
    const posterior = new NormalPosterior();
    const before = posterior.strength();
    for (let i = 0; i < 10; i += 1) posterior.observe(i);
    expect(posterior.strength()).toBeGreaterThan(before);
    expect(posterior.strength()).toBeCloseTo(NORMAL_PRIOR.pseudoCount + 10, 10);
  });

  it("produces a credible interval that brackets the mean and is symmetric for symmetric data", () => {
    const posterior = new NormalPosterior();
    for (const value of [9, 10, 11, 10, 9, 11, 10]) posterior.observe(value);
    const mean = posterior.mean();
    const [low, high] = posterior.credibleInterval(0.95);
    expect(low).toBeLessThan(mean);
    expect(high).toBeGreaterThan(mean);
    // Equal-tailed interval around a near-symmetric posterior is near-symmetric.
    expect(Math.abs(mean - low - (high - mean))).toBeLessThan(1e-6);
  });

  it("widens the credible interval at a higher level", () => {
    const posterior = new NormalPosterior();
    for (const value of [4, 5, 6, 5, 4, 6]) posterior.observe(value);
    const [low90, high90] = posterior.credibleInterval(0.9);
    const [low99, high99] = posterior.credibleInterval(0.99);
    expect(high99 - low99).toBeGreaterThan(high90 - low90);
  });

  it("draws finite Thompson samples that concentrate near the mean with evidence", () => {
    const posterior = new NormalPosterior();
    for (let i = 0; i < 400; i += 1) posterior.observe(20 + ((i % 5) - 2));
    const rnd = mulberry32(7);
    let sum = 0;
    const draws = 2000;
    for (let i = 0; i < draws; i += 1) {
      const sample = posterior.sample(rnd);
      expect(Number.isFinite(sample)).toBe(true);
      sum += sample;
    }
    expect(sum / draws).toBeCloseTo(20, 0);
  });

  it("round-trips through a snapshot", () => {
    const posterior = new NormalPosterior();
    for (const value of [1, 2, 3, 4]) posterior.observe(value);
    const restored = NormalPosterior.fromSnapshot(posterior.snapshot());
    expect(restored.snapshot()).toEqual(posterior.snapshot());
    expect(restored.mean()).toBeCloseTo(posterior.mean(), 12);
  });

  it("resets to the prior", () => {
    const posterior = new NormalPosterior();
    for (const value of [50, 60, 70]) posterior.observe(value);
    posterior.reset();
    expect(posterior.trials).toBe(0);
    expect(posterior.mean()).toBe(NORMAL_PRIOR.mean);
  });

  it("rejects an invalid prior", () => {
    expect(() => new NormalPosterior({ mean: 0, pseudoCount: 0, shape: 1, scale: 1 })).toThrow(
      BayesDecideError,
    );
    expect(() => new NormalPosterior({ mean: 0, pseudoCount: 1, shape: -1, scale: 1 })).toThrow();
    expect(
      () => new NormalPosterior({ mean: Number.NaN, pseudoCount: 1, shape: 1, scale: 1 }),
    ).toThrow();
  });

  it("rejects a non-finite observation", () => {
    const posterior = new NormalPosterior();
    expect(() => posterior.observe(Number.POSITIVE_INFINITY)).toThrow(BayesDecideError);
    expect(() => posterior.observe(Number.NaN)).toThrow();
  });

  it("rejects a credible level outside the open unit interval", () => {
    const posterior = new NormalPosterior();
    expect(() => posterior.credibleInterval(0)).toThrow(BayesDecideError);
    expect(() => posterior.credibleInterval(1)).toThrow();
  });

  it("rejects a malformed snapshot", () => {
    expect(() => NormalPosterior.fromSnapshot({ count: -1, runningMean: 0, m2: 0 })).toThrow(
      BayesDecideError,
    );
    expect(() => NormalPosterior.fromSnapshot({ count: 1, runningMean: 0, m2: -1 })).toThrow();
  });
});
