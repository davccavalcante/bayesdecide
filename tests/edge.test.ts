import { describe, expect, it } from "vitest";
import * as edge from "../src/edge/index.js";

describe("edge barrel", () => {
  it("re-exports the node-free core and the audit trail", () => {
    expect(typeof edge.createExperiment).toBe("function");
    expect(typeof edge.AuditLog).toBe("function");
    expect(typeof edge.ThompsonSampler).toBe("function");
    expect(typeof edge.probabilityBest).toBe("function");
    expect(typeof edge.BetaPosterior).toBe("function");
    const experiment = edge.createExperiment({ seed: 1, variants: [{ id: "a" }] });
    experiment.observe("a", 1);
    expect(experiment.report()[0]?.trials).toBe(1);
  });
});
