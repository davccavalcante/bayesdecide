// Best-arm identification. The question that ends an experiment is not "which
// variant has the highest mean" but "how sure are we that it is actually the
// best". We answer it by Monte Carlo over the posteriors: draw once from every
// variant, credit the argmax, repeat thousands of times. The fraction of draws a
// variant wins is the posterior probability that it is the best arm. The
// sequential stopping rule reads exactly this number.

import type { Posterior, VariantId } from "../types.js";

const DEFAULT_DRAWS = 2000;

// Posterior probability that each variant is the best arm, estimated by Monte
// Carlo. The returned values are non-negative and sum to 1 (over a non-empty
// set), so they read directly as probabilities.
export function probabilityBest(
  posteriors: ReadonlyMap<VariantId, Posterior>,
  rnd: () => number,
  draws = DEFAULT_DRAWS,
): Map<VariantId, number> {
  const wins = new Map<VariantId, number>();
  for (const variant of posteriors.keys()) wins.set(variant, 0);
  if (posteriors.size === 0 || draws <= 0) return wins;
  for (let d = 0; d < draws; d += 1) {
    let bestVariant: VariantId | undefined;
    let bestValue = Number.NEGATIVE_INFINITY;
    for (const [variant, posterior] of posteriors) {
      const value = posterior.sample(rnd);
      if (value > bestValue) {
        bestValue = value;
        bestVariant = variant;
      }
    }
    const key = bestVariant as VariantId;
    wins.set(key, (wins.get(key) as number) + 1);
  }
  const out = new Map<VariantId, number>();
  for (const [variant, count] of wins) out.set(variant, count / draws);
  return out;
}

// The variant with the highest posterior mean, the current leader by point
// estimate. Returns null for an empty set.
export function leadingArm(posteriors: ReadonlyMap<VariantId, Posterior>): VariantId | null {
  let best: VariantId | null = null;
  let bestMean = Number.NEGATIVE_INFINITY;
  for (const [variant, posterior] of posteriors) {
    const m = posterior.mean();
    if (m > bestMean) {
      bestMean = m;
      best = variant;
    }
  }
  return best;
}
