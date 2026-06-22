import { describe, expect, it } from "vitest";
import { createPromptRouter } from "../src/adapter/index.js";
import { BayesDecideError } from "../src/errors.js";
import { createExperiment } from "../src/index.js";

describe("prompt router adapter", () => {
  it("registers prompt variants on the experiment automatically", () => {
    const experiment = createExperiment({ seed: 1 });
    createPromptRouter({
      experiment,
      prompts: { concise: "Answer briefly.", detailed: "Explain step by step." },
    });
    expect(
      experiment
        .variants()
        .map((v) => v.id)
        .sort(),
    ).toEqual(["concise", "detailed"]);
  });

  it("routes to a registered prompt payload", () => {
    const experiment = createExperiment({ seed: 1 });
    const router = createPromptRouter({
      experiment,
      prompts: { a: "prompt A", b: "prompt B" },
    });
    const routed = router.route();
    expect(["a", "b"]).toContain(routed.variant);
    expect(routed.prompt).toBe(routed.variant === "a" ? "prompt A" : "prompt B");
    expect(routed.cohort).toBe("default");
  });

  it("runs the full route, generate, score, observe loop and learns the better prompt", async () => {
    const experiment = createExperiment({ seed: 1, strategy: "greedy" });
    const router = createPromptRouter({
      experiment,
      prompts: { good: "the strong prompt", weak: "the poor prompt" },
    });
    for (let i = 0; i < 40; i += 1) {
      await router.run(
        (prompt) => prompt,
        (_output, routed) => (routed.variant === "good" ? 1 : 0),
      );
    }
    expect(experiment.best()).toBe("good");
    const total = experiment.report().reduce((n, r) => n + r.trials, 0);
    expect(total).toBe(40);
  });

  it("records a reward through the router", () => {
    const experiment = createExperiment({ seed: 1, strategy: "greedy" });
    const router = createPromptRouter({ experiment, prompts: { a: "x", b: "y" } });
    for (let i = 0; i < 10; i += 1) router.record("a", 1);
    expect(experiment.best()).toBe("a");
  });

  it("rejects an empty prompt map", () => {
    const experiment = createExperiment({ seed: 1 });
    expect(() => createPromptRouter({ experiment, prompts: {} })).toThrow(BayesDecideError);
  });
});
