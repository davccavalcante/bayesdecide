import { describe, expect, it } from "vitest";
import { createExperiment } from "../src/index.js";

describe("contextual bandit by cohort", () => {
  it("learns a different winner per cohort", () => {
    const experiment = createExperiment({
      seed: 1,
      strategy: "greedy",
      variants: [{ id: "formal" }, { id: "casual" }],
    });
    // Formal wins for enterprise, casual wins for consumer.
    for (let i = 0; i < 30; i += 1) {
      experiment.observe("formal", 1, "enterprise");
      experiment.observe("casual", 0, "enterprise");
      experiment.observe("formal", 0, "consumer");
      experiment.observe("casual", 1, "consumer");
    }
    expect(experiment.best("enterprise")).toBe("formal");
    expect(experiment.best("consumer")).toBe("casual");
    // The default cohort is untouched, so both sit at the prior.
    const def = experiment.report();
    expect(def.every((r) => r.trials === 0)).toBe(true);
  });
});
