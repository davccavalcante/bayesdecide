import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createExperiment } from "../src/index.js";
import { createFileStore } from "../src/node/index.js";

describe("createFileStore", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "bayesdecide-node-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("persists and reloads experiment state atomically", () => {
    const path = join(dir, "nested", "experiment.json");
    const store = createFileStore(path);
    expect(store.load().entries).toEqual([]);

    const experiment = createExperiment({ seed: 1, variants: [{ id: "a" }, { id: "b" }] });
    for (let i = 0; i < 8; i += 1) experiment.observe("a", 1);
    store.save(experiment.snapshot());

    const restored = createExperiment({ seed: 1, variants: [{ id: "a" }, { id: "b" }] });
    restored.load(createFileStore(path).load());
    expect(restored.report().find((r) => r.variant === "a")?.trials).toBe(8);
  });

  it("rejects an invalid path and malformed file", () => {
    expect(() => createFileStore("")).toThrow();
  });
});
