import { describe, expect, it } from "vitest";
import { DEFAULT_COHORT, PosteriorStore } from "../src/store/index.js";

describe("PosteriorStore", () => {
  it("keeps a posterior per (variant, cohort) and counts trials", () => {
    const store = new PosteriorStore();
    store.observe("a", DEFAULT_COHORT, 1);
    store.observe("a", DEFAULT_COHORT, 0);
    store.observe("a", "power-users", 1);
    expect(store.get("a", DEFAULT_COHORT).strength()).toBe(4);
    expect(store.trialsOf("a", DEFAULT_COHORT)).toBe(2);
    expect(store.get("a", "power-users").mean()).toBeGreaterThan(0.5);
    expect(store.cohorts().sort()).toEqual(["default", "power-users"]);
  });

  it("separates beliefs by cohort, the contextual dimension", () => {
    const store = new PosteriorStore();
    for (let i = 0; i < 15; i += 1) store.observe("v", "new", 1);
    for (let i = 0; i < 15; i += 1) store.observe("v", "returning", 0);
    expect(store.get("v", "new").mean()).toBeGreaterThan(0.8);
    expect(store.get("v", "returning").mean()).toBeLessThan(0.2);
  });

  it("applies per-variant priors and reports posteriors for unseen variants", () => {
    const store = new PosteriorStore({
      prior: { alpha: 1, beta: 1 },
      perVariantPrior: { vip: { alpha: 8, beta: 2 } },
    });
    const posteriors = store.posteriorsFor(["vip", "other"], DEFAULT_COHORT);
    expect(posteriors.get("vip")?.mean()).toBeCloseTo(0.8, 10);
    expect(posteriors.get("other")?.mean()).toBeCloseTo(0.5, 10);
    expect(store.totalTrials(["vip", "other"])).toBe(0);
  });

  it("decays evidence over time with an injected clock", () => {
    let now = 0;
    const store = new PosteriorStore({ halfLifeMs: 1000, clock: () => now });
    for (let i = 0; i < 20; i += 1) store.observe("a", DEFAULT_COHORT, 1);
    const before = store.get("a", DEFAULT_COHORT).mean();
    now = 10000;
    const decayed = store.get("a", DEFAULT_COHORT).mean();
    expect(decayed).toBeLessThan(before);
    expect(decayed).toBeGreaterThan(0.5);
  });

  it("round-trips through a snapshot, validates, and resets", () => {
    const store = new PosteriorStore();
    store.observe("a", DEFAULT_COHORT, 1);
    const snapshot = store.snapshot();
    const restored = new PosteriorStore();
    restored.load(snapshot);
    expect(restored.snapshot()).toEqual(snapshot);
    expect(restored.trialsOf("a")).toBe(1);
    expect(() => restored.load({ version: 2 } as never)).toThrow();
    store.reset();
    expect(store.cohorts()).toEqual([]);
  });

  it("keeps a Gaussian posterior under the normal reward model", () => {
    const store = new PosteriorStore({ model: "normal" });
    for (const value of [100, 120, 110, 130]) store.observe("latency", DEFAULT_COHORT, value);
    expect(store.get("latency").mean()).toBeGreaterThan(80);
    expect(store.trialsOf("latency")).toBe(4);
    const restored = new PosteriorStore({ model: "normal" });
    restored.load(store.snapshot());
    expect(restored.snapshot()).toEqual(store.snapshot());
    expect(restored.get("latency").mean()).toBeCloseTo(store.get("latency").mean(), 9);
  });

  it("rejects a snapshot whose model does not match the store", () => {
    const bernoulli = new PosteriorStore();
    bernoulli.observe("a", DEFAULT_COHORT, 1);
    const normal = new PosteriorStore({ model: "normal" });
    expect(() => normal.load(bernoulli.snapshot())).toThrow();
  });

  it("does not decay the normal model", () => {
    let now = 0;
    const store = new PosteriorStore({ model: "normal", halfLifeMs: 1000, clock: () => now });
    for (const value of [10, 10, 10, 10]) store.observe("a", DEFAULT_COHORT, value);
    const before = store.get("a").mean();
    now = 100000;
    expect(store.get("a").mean()).toBeCloseTo(before, 9);
  });
});
