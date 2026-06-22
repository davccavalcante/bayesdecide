import { describe, expect, it } from "vitest";
import { decideStop } from "../src/promotion/index.js";

describe("decideStop", () => {
  it("promotes a winner once it clears the confidence and the trial floor", () => {
    const decision = decideStop(
      new Map([
        ["a", 0.02],
        ["b", 0.98],
      ]),
      100,
      {
        confidence: 0.95,
        minTrials: 50,
      },
    );
    expect(decision.done).toBe(true);
    expect(decision.best).toBe("b");
    expect(decision.reason).toBe("winner-found");
  });

  it("waits when the trial floor is not yet reached", () => {
    const decision = decideStop(
      new Map([
        ["a", 0.02],
        ["b", 0.98],
      ]),
      10,
      { minTrials: 50 },
    );
    expect(decision.done).toBe(false);
    expect(decision.reason).toBe("min-trials-not-reached");
    expect(decision.best).toBe("b");
  });

  it("stays inconclusive when no variant is confident enough", () => {
    const decision = decideStop(
      new Map([
        ["a", 0.55],
        ["b", 0.45],
      ]),
      100,
      { confidence: 0.95 },
    );
    expect(decision.done).toBe(false);
    expect(decision.reason).toBe("inconclusive");
  });

  it("forces a decision at the max-trials cap", () => {
    const decision = decideStop(
      new Map([
        ["a", 0.6],
        ["b", 0.4],
      ]),
      1000,
      {
        confidence: 0.95,
        maxTrials: 1000,
      },
    );
    expect(decision.done).toBe(true);
    expect(decision.reason).toBe("max-trials-reached");
    expect(decision.best).toBe("a");
  });

  it("reports no-variants for an empty set and validates confidence", () => {
    const decision = decideStop(new Map(), 0);
    expect(decision.reason).toBe("no-variants");
    expect(decision.best).toBeNull();
    expect(() => decideStop(new Map([["a", 1]]), 1, { confidence: 1 })).toThrow();
  });
});
