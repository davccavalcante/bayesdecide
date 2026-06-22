import { describe, expect, it } from "vitest";
import { VariantRegistry } from "../src/registry/index.js";

describe("VariantRegistry", () => {
  it("registers and reads variants with labels, priors, and metadata", () => {
    const registry = new VariantRegistry();
    registry.add({ id: "a", label: "concise", prior: { alpha: 8, beta: 2 }, metadata: { v: 3 } });
    registry.add({ id: "b" });
    expect(registry.size()).toBe(2);
    expect(registry.ids()).toEqual(["a", "b"]);
    expect(registry.has("a")).toBe(true);
    const a = registry.get("a");
    expect(a.label).toBe("concise");
    expect(a.prior).toEqual({ alpha: 8, beta: 2 });
    expect(a.metadata).toEqual({ v: 3 });
    const b = registry.get("b");
    expect(b.label).toBeUndefined();
    expect(b.prior).toBeUndefined();
  });

  it("rejects empty and duplicate ids", () => {
    const registry = new VariantRegistry();
    registry.add({ id: "x" });
    expect(() => registry.add({ id: "x" })).toThrow();
    expect(() => registry.add({ id: "" })).toThrow();
  });

  it("throws on an unknown variant and removes registered ones", () => {
    const registry = new VariantRegistry();
    registry.add({ id: "x" });
    expect(() => registry.get("y")).toThrow();
    registry.remove("x");
    expect(registry.has("x")).toBe(false);
    expect(registry.list()).toEqual([]);
  });
});
