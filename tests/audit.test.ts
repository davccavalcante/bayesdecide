import { describe, expect, it } from "vitest";
import { AuditLog, sha256Hex } from "../src/audit/index.js";

describe("AuditLog", () => {
  it("seals and verifies a chain, and rejects tampering", async () => {
    const log = new AuditLog();
    await log.append({ kind: "select", variant: "a", cohort: "default", at: 1 });
    expect(await log.verify()).toBe(true);
    const entry = await log.append({
      kind: "observe",
      variant: "a",
      cohort: "default",
      reward: 1,
      at: 2,
    });
    const decision = await log.append({
      kind: "decision",
      cohort: "default",
      probabilityBest: 0.97,
      reason: "winner-found",
      at: 3,
    });
    expect(log.list()).toHaveLength(3);
    expect(decision.previousHash).toBe(entry.hash);
    expect(await log.verify()).toBe(true);
    (entry.event as { reward?: number }).reward = 0;
    expect(await log.verify()).toBe(false);
  });

  it("hashes deterministically", async () => {
    expect(await sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });
});
