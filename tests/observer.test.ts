import { describe, expect, it } from "vitest";
import { createExperiment } from "../src/index.js";
import type { ExperimentDecision, Selection } from "../src/types.js";

describe("experiment observer", () => {
  it("notifies onSelect, onObserve, and onDecision", () => {
    const selects: Selection[] = [];
    const observes: Array<{ variant: string; cohort: string; reward: number }> = [];
    const decisions: ExperimentDecision[] = [];
    const experiment = createExperiment({
      seed: 1,
      variants: [{ id: "a" }, { id: "b" }],
      observer: {
        onSelect: (s) => selects.push(s),
        onObserve: (variant, cohort, reward) => observes.push({ variant, cohort, reward }),
        onDecision: (d) => decisions.push(d),
      },
    });
    const sel = experiment.select();
    experiment.observe(sel.variant, 1);
    experiment.decide();
    expect(selects).toHaveLength(1);
    expect(selects[0]).toEqual(sel);
    expect(observes).toEqual([{ variant: sel.variant, cohort: "default", reward: 1 }]);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.reason).toBeDefined();
  });

  it("never lets an observer error break the experiment", () => {
    const experiment = createExperiment({
      seed: 1,
      variants: [{ id: "a" }],
      observer: {
        onSelect: () => {
          throw new Error("sink down");
        },
        onObserve: () => {
          throw new Error("sink down");
        },
        onDecision: () => {
          throw new Error("sink down");
        },
      },
    });
    expect(() => experiment.select()).not.toThrow();
    expect(() => experiment.observe("a", 1)).not.toThrow();
    expect(() => experiment.decide()).not.toThrow();
  });
});
