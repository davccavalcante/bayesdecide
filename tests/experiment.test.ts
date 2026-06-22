import { describe, expect, it } from "vitest";
import { createExperiment } from "../src/index.js";
import { mulberry32 } from "../src/rng.js";

describe("Experiment", () => {
  it("registers variants and selects one of them", () => {
    const experiment = createExperiment({
      seed: 1,
      variants: [{ id: "a" }, { id: "b" }, { id: "c" }],
    });
    expect(experiment.variants().map((v) => v.id)).toEqual(["a", "b", "c"]);
    const selection = experiment.select();
    expect(["a", "b", "c"]).toContain(selection.variant);
    expect(selection.cohort).toBe("default");
    expect(selection.sampledReward).toBeGreaterThanOrEqual(0);
    expect(selection.sampledReward).toBeLessThanOrEqual(1);
  });

  it("learns the best variant and routes most traffic to it", () => {
    const truth: Record<string, number> = { weak: 0.3, mid: 0.5, strong: 0.8 };
    const outcome = mulberry32(7);
    const experiment = createExperiment({
      seed: 1,
      variants: Object.keys(truth).map((id) => ({ id })),
    });
    const pulls: Record<string, number> = { weak: 0, mid: 0, strong: 0 };
    for (let i = 0; i < 1500; i += 1) {
      const { variant } = experiment.select();
      pulls[variant] = (pulls[variant] ?? 0) + 1;
      experiment.observe(variant, outcome() < (truth[variant] as number) ? 1 : 0);
    }
    expect(experiment.best()).toBe("strong");
    // Thompson sends the clear majority of traffic to the strong variant.
    expect((pulls["strong"] as number) / 1500).toBeGreaterThan(0.6);
    expect(pulls["weak"]).toBeLessThan(pulls["strong"] as number);
  });

  it("promotes a winner once the posterior is confident, not before", () => {
    const outcome = mulberry32(3);
    const truth: Record<string, number> = { a: 0.2, b: 0.75 };
    const experiment = createExperiment({
      seed: 1,
      variants: [{ id: "a" }, { id: "b" }],
      confidence: 0.95,
      minTrials: 20,
    });
    // Too little evidence at the start: no promotion yet.
    experiment.observe("b", 1);
    expect(experiment.promote()).toBeNull();
    for (let i = 0; i < 400; i += 1) {
      const { variant } = experiment.select();
      experiment.observe(variant, outcome() < (truth[variant] as number) ? 1 : 0);
    }
    const decision = experiment.decide();
    expect(decision.done).toBe(true);
    expect(decision.reason).toBe("winner-found");
    expect(decision.best).toBe("b");
    expect(experiment.promote()).toBe("b");
  });

  it("reports per-variant posteriors best-first with probability of best", () => {
    const experiment = createExperiment({ seed: 1, strategy: "greedy" });
    experiment.addVariant({ id: "x", label: "v1" });
    experiment.addVariant({ id: "y", label: "v2" });
    for (let i = 0; i < 10; i += 1) experiment.observe("x", 1);
    for (let i = 0; i < 10; i += 1) experiment.observe("y", 0);
    const report = experiment.report();
    expect(report[0]?.variant).toBe("x");
    expect(report[0]?.label).toBe("v1");
    expect(report[0]?.mean).toBeGreaterThan(report[1]?.mean as number);
    expect(report[0]?.probabilityBest).toBeGreaterThan(0.9);
    expect(report[0]?.trials).toBe(10);
    const pBest = experiment.probabilityBest();
    expect(pBest["x"]).toBeGreaterThan(pBest["y"] as number);
  });

  it("supports continuous rewards from an LLM-as-judge score", () => {
    const experiment = createExperiment({ seed: 1, strategy: "greedy", variants: [{ id: "p" }] });
    experiment.observe("p", 0.8);
    experiment.observe("p", 0.6);
    // Two rewards averaging 0.7 fold in as fractional evidence.
    const report = experiment.report();
    expect(report[0]?.mean).toBeCloseTo((1 + 1.4) / (2 + 2), 6);
  });

  it("runs the one-call pull path and folds the reward back in", async () => {
    const experiment = createExperiment({ seed: 1, variants: [{ id: "a" }, { id: "b" }] });
    const out = await experiment.pull(
      (variant) => `output for ${variant}`,
      (output) => (output.includes("a") ? 1 : 0.5),
    );
    expect(["a", "b"]).toContain(out.variant);
    expect(out.output).toContain(out.variant);
    expect(experiment.report().reduce((n, r) => n + r.trials, 0)).toBe(1);
  });

  it("rejects observing an unregistered variant", () => {
    const experiment = createExperiment({ seed: 1, variants: [{ id: "a" }] });
    expect(() => experiment.observe("ghost", 1)).toThrow();
  });

  it("round-trips through a snapshot and resets", () => {
    const experiment = createExperiment({ seed: 1, variants: [{ id: "a" }] });
    for (let i = 0; i < 5; i += 1) experiment.observe("a", 1);
    const snapshot = experiment.snapshot();
    const restored = createExperiment({ seed: 1, variants: [{ id: "a" }] });
    restored.load(snapshot);
    expect(restored.report()[0]?.trials).toBe(5);
    experiment.reset();
    expect(experiment.report()[0]?.trials).toBe(0);
  });

  it("optimizes an unbounded continuous reward under the normal model", () => {
    const experiment = createExperiment({
      seed: 3,
      rewardModel: "normal",
      variants: [{ id: "cheap" }, { id: "pricey" }],
    });
    // Rewards are utilities to maximize: cheap delivers around 8, pricey around 3,
    // both well outside the [0, 1] range a Beta arm could represent.
    for (let i = 0; i < 60; i += 1) {
      experiment.observe("cheap", 8 + ((i % 4) - 1.5));
      experiment.observe("pricey", 3 + ((i % 4) - 1.5));
    }
    expect(experiment.best()).toBe("cheap");
    const report = experiment.report();
    expect(report[0]?.variant).toBe("cheap");
    expect(report[0]?.mean).toBeGreaterThan(6);
    const [low, high] = report[0]?.credibleInterval ?? [0, 0];
    expect(Number.isFinite(low)).toBe(true);
    expect(Number.isFinite(high)).toBe(true);
    const decision = experiment.decide();
    expect(decision.best).toBe("cheap");
  });

  it("stops on an anytime-valid winner under unlimited peeking", () => {
    const experiment = createExperiment({
      seed: 5,
      stopping: "anytime-valid",
      alpha: 0.05,
      variants: [{ id: "a" }, { id: "b" }],
    });
    let stoppedAt = 0;
    for (let i = 0; i < 200; i += 1) {
      experiment.observe("a", i % 10 < 9 ? 1 : 0);
      experiment.observe("b", i % 10 < 1 ? 1 : 0);
      if (experiment.decide().done) {
        stoppedAt = i + 1;
        break;
      }
    }
    expect(stoppedAt).toBeGreaterThan(0);
    const decision = experiment.decide();
    expect(decision.done).toBe(true);
    expect(decision.best).toBe("a");
    expect(decision.reason).toBe("winner-found");
    expect(decision.probabilityBest).toBeCloseTo(0.95, 10);
  });

  it("derives alpha from confidence and rejects unsupported anytime-valid configs", () => {
    const experiment = createExperiment({
      seed: 1,
      stopping: "anytime-valid",
      confidence: 0.99,
      variants: [{ id: "a" }, { id: "b" }],
    });
    for (let i = 0; i < 40; i += 1) {
      experiment.observe("a", 1);
      experiment.observe("b", 0);
    }
    expect(experiment.decide().probabilityBest).toBeCloseTo(0.99, 10);
    expect(() => createExperiment({ stopping: "anytime-valid", rewardModel: "normal" })).toThrow();
    expect(() =>
      createExperiment({ stopping: "anytime-valid", decay: { halfLifeMs: 1000 } }),
    ).toThrow();
  });

  it("round-trips a normal-model experiment through a snapshot", () => {
    const experiment = createExperiment({
      seed: 1,
      rewardModel: "normal",
      variants: [{ id: "a" }],
    });
    for (const value of [12, 14, 13, 15]) experiment.observe("a", value);
    const restored = createExperiment({
      seed: 1,
      rewardModel: "normal",
      variants: [{ id: "a" }],
    });
    restored.load(experiment.snapshot());
    expect(restored.report()[0]?.trials).toBe(4);
    expect(restored.report()[0]?.mean).toBeCloseTo(experiment.report()[0]?.mean ?? 0, 9);
  });
});
