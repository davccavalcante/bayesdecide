import { describe, expect, it } from "vitest";
import { BayesDecideError } from "../src/errors.js";
import { mulberry32 } from "../src/rng.js";
import { confidenceSequence, decideStopAnytimeValid } from "../src/sequential/index.js";

describe("confidence sequence", () => {
  it("is the full unit interval with no evidence", () => {
    expect(confidenceSequence({ successes: 0, trials: 0 })).toEqual([0, 1]);
  });

  it("brackets the empirical mean and shrinks as evidence accrues", () => {
    const few = confidenceSequence({ successes: 6, trials: 10 });
    const many = confidenceSequence({ successes: 600, trials: 1000 });
    expect(few[0]).toBeLessThan(0.6);
    expect(few[1]).toBeGreaterThan(0.6);
    expect(many[0]).toBeLessThan(0.6);
    expect(many[1]).toBeGreaterThan(0.6);
    expect(many[1] - many[0]).toBeLessThan(few[1] - few[0]);
  });

  it("pins the boundary at zero or one for all-failure or all-success streams", () => {
    const allFail = confidenceSequence({ successes: 0, trials: 50 });
    const allWin = confidenceSequence({ successes: 50, trials: 50 });
    expect(allFail[0]).toBe(0);
    expect(allFail[1]).toBeLessThan(1);
    expect(allWin[1]).toBe(1);
    expect(allWin[0]).toBeGreaterThan(0);
  });

  it("rejects an invalid alpha or malformed evidence", () => {
    expect(() => confidenceSequence({ successes: 1, trials: 2 }, { alpha: 0 })).toThrow(
      BayesDecideError,
    );
    expect(() => confidenceSequence({ successes: 3, trials: 2 })).toThrow(BayesDecideError);
    expect(() => confidenceSequence({ successes: 1, trials: -1 })).toThrow();
  });

  // The defining property: coverage holds uniformly over time, so peeking after
  // every observation must not blow the error budget. Simulate the null (a fair
  // coin) many times and confirm the running interval almost never excludes the
  // truth across the whole stream, at a rate within the alpha budget.
  it("controls the error rate under unlimited peeking (anytime-valid)", () => {
    const alpha = 0.1;
    const runs = 150;
    const horizon = 120;
    const truth = 0.5;
    let everMissed = 0;
    for (let run = 0; run < runs; run += 1) {
      const rnd = mulberry32(run + 1);
      let successes = 0;
      let missed = false;
      for (let n = 1; n <= horizon; n += 1) {
        if (rnd() < truth) successes += 1;
        const [low, high] = confidenceSequence({ successes, trials: n }, { alpha });
        if (truth < low || truth > high) {
          missed = true;
          break;
        }
      }
      if (missed) everMissed += 1;
    }
    // Ville's inequality caps the miss probability at alpha; the bound is
    // conservative, so the empirical rate sits well below it.
    expect(everMissed / runs).toBeLessThanOrEqual(alpha);
    // Explicit timeout: this Monte Carlo runs slower under v8 coverage on CI
    // runners than the 5s default, so give it generous headroom.
  }, 20000);
});

describe("anytime-valid best-arm stopping", () => {
  it("declares a winner once the leader's interval clears the rest", () => {
    const evidence = new Map([
      ["a", { successes: 90, trials: 100 }],
      ["b", { successes: 10, trials: 100 }],
    ]);
    const decision = decideStopAnytimeValid(evidence, { alpha: 0.05 });
    expect(decision.done).toBe(true);
    expect(decision.best).toBe("a");
    expect(decision.reason).toBe("winner-found");
    expect(decision.probabilityBest).toBeCloseTo(0.95, 10);
    expect(decision.trials).toBe(200);
  });

  it("stays inconclusive while the intervals overlap", () => {
    const evidence = new Map([
      ["a", { successes: 11, trials: 20 }],
      ["b", { successes: 9, trials: 20 }],
    ]);
    const decision = decideStopAnytimeValid(evidence, { alpha: 0.05 });
    expect(decision.done).toBe(false);
    expect(decision.reason).toBe("inconclusive");
    expect(decision.probabilityBest).toBe(0);
  });

  it("honors the minimum and maximum trial bounds", () => {
    const separated = new Map([
      ["a", { successes: 18, trials: 20 }],
      ["b", { successes: 2, trials: 20 }],
    ]);
    expect(decideStopAnytimeValid(separated, { alpha: 0.05, minTrials: 1000 }).reason).toBe(
      "min-trials-not-reached",
    );
    const overlapping = new Map([
      ["a", { successes: 6, trials: 10 }],
      ["b", { successes: 5, trials: 10 }],
    ]);
    const capped = decideStopAnytimeValid(overlapping, { alpha: 0.05, maxTrials: 20 });
    expect(capped.done).toBe(true);
    expect(capped.reason).toBe("max-trials-reached");
  });

  it("returns no-variants for an empty set", () => {
    const decision = decideStopAnytimeValid(new Map());
    expect(decision.best).toBeNull();
    expect(decision.reason).toBe("no-variants");
  });
});
