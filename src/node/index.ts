// Durable, file-backed persistence for the posterior store. This is the only
// entry point that touches a Node built-in (node:fs and node:path). Writes are
// atomic: the snapshot is written to a temporary file and then renamed over the
// target, so a crash mid-write never corrupts the store. Experiment learning
// therefore survives a restart with no database.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { BayesDecideError } from "../errors.js";
import type { PosteriorStoreSnapshot } from "../store/index.js";

export interface FileStore {
  // Read the snapshot from disk. Returns an empty snapshot when the file is
  // absent, so a first run starts clean.
  load(): PosteriorStoreSnapshot;
  // Write the snapshot to disk atomically.
  save(snapshot: PosteriorStoreSnapshot): void;
  // The resolved file path.
  readonly path: string;
}

const EMPTY: PosteriorStoreSnapshot = { version: 1, entries: [] };

export function createFileStore(path: string): FileStore {
  if (typeof path !== "string" || path.length === 0) {
    throw new BayesDecideError("INVALID_CONFIG", "file store path must be a non-empty string.");
  }

  return {
    path,
    load(): PosteriorStoreSnapshot {
      let raw: string;
      try {
        raw = readFileSync(path, "utf8");
      } catch {
        return EMPTY;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new BayesDecideError("INVALID_SNAPSHOT", `store file is not valid JSON: ${path}`);
      }
      const snapshot = parsed as PosteriorStoreSnapshot;
      if (snapshot.version !== 1 || !Array.isArray(snapshot.entries)) {
        throw new BayesDecideError("INVALID_SNAPSHOT", `unsupported store file shape: ${path}`);
      }
      return snapshot;
    },
    save(snapshot: PosteriorStoreSnapshot): void {
      mkdirSync(dirname(path), { recursive: true });
      const tmp = `${path}.${Date.now().toString(36)}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
      renameSync(tmp, path);
    },
  };
}
