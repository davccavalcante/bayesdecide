// A tamper-evident, append-only audit log of experiment events. Each entry
// chains to the previous one through a SHA-256 hash of its canonical form, so
// any later edit, deletion, or reordering breaks the chain and `verify` returns
// false. Built on the Web Crypto API (globalThis.crypto.subtle), not
// node:crypto, so it runs unchanged in Node, edge runtimes, and the browser.
// This matters for governance: when an experiment promotes a variant, the
// selection and outcome record must be verifiable, so any later tampering is
// detectable by re-checking the chain.

import { canonicalize } from "../canonical.js";

const GENESIS_HASH = "0".repeat(64);

export interface ExperimentEvent {
  // The kind of event: a selection, an observed outcome, or a stopping decision.
  readonly kind: "select" | "observe" | "decision";
  // The variant the event concerned, when applicable.
  readonly variant?: string;
  // The cohort the event concerned.
  readonly cohort: string;
  // The observed reward, for an observe event.
  readonly reward?: number;
  // The leading variant's probability of being best, for a decision event.
  readonly probabilityBest?: number;
  // The decision reason, for a decision event.
  readonly reason?: string;
  // Event timestamp in epoch milliseconds.
  readonly at: number;
}

export interface AuditEntry {
  readonly index: number;
  readonly event: ExperimentEvent;
  readonly previousHash: string;
  readonly hash: string;
}

export class AuditLog {
  private readonly entries: AuditEntry[] = [];

  // Append an experiment event, chaining it to the current head.
  async append(event: ExperimentEvent): Promise<AuditEntry> {
    const previousHash = this.seal();
    const hash = await sha256Hex(`${canonicalize(event)}|${previousHash}`);
    const entry: AuditEntry = { index: this.entries.length, event, previousHash, hash };
    this.entries.push(entry);
    return entry;
  }

  list(): readonly AuditEntry[] {
    return this.entries;
  }

  // The current head hash, or the genesis hash for an empty log.
  seal(): string {
    const head = this.entries[this.entries.length - 1];
    return head ? head.hash : GENESIS_HASH;
  }

  // Recompute the whole chain and confirm nothing was altered.
  async verify(): Promise<boolean> {
    let previousHash = GENESIS_HASH;
    for (const entry of this.entries) {
      if (entry.previousHash !== previousHash) return false;
      const expected = await sha256Hex(`${canonicalize(entry.event)}|${previousHash}`);
      if (entry.hash !== expected) return false;
      previousHash = entry.hash;
    }
    return true;
  }
}

// Hex-encoded SHA-256 over a UTF-8 string, via the Web Crypto API.
export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += (bytes[i] as number).toString(16).padStart(2, "0");
  }
  return hex;
}
