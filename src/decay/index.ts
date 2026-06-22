// Exponential time-decay of evidence. A prompt that won last quarter is not
// guaranteed to win today: providers drift, traffic shifts, the world moves. An
// opt-in half-life relaxes stale evidence back toward the prior so a long-stale
// variant does not keep its lead on history alone.

import { BayesDecideError } from "../errors.js";

export interface DecayConfig {
  // Half-life of evidence in milliseconds: after this much time, accumulated
  // evidence above the prior is halved.
  readonly halfLifeMs: number;
}

// The decay multiplier for `elapsedMs` of age given a half-life: 0.5 raised to
// the number of half-lives elapsed. Returns 1 for non-positive elapsed time.
export function decayFactor(elapsedMs: number, halfLifeMs: number): number {
  if (!Number.isFinite(halfLifeMs) || !(halfLifeMs > 0)) {
    throw new BayesDecideError("INVALID_CONFIG", "halfLifeMs must be a positive finite number.");
  }
  if (!(elapsedMs > 0)) return 1;
  return 0.5 ** (elapsedMs / halfLifeMs);
}
