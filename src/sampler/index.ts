// The Thompson sampler, the heart of the bandit. For each decision it draws one
// sample from every variant's posterior over its reward and picks the variant
// with the highest draw. A variant that looks best gets chosen most often, but a
// promising under-explored variant still wins draws in proportion to the chance
// it is actually best, which is what balances exploration and exploitation.
// Thompson sampling is a widely used default for this; in theory its regret
// grows only logarithmically in the number of trials, a property of the
// algorithm rather than a guarantee this package enforces on your workload. The
// greedy strategy instead picks the posterior mean, useful once you want to
// exploit a settled winner.

import { BayesDecideError } from "../errors.js";
import type { Posterior, VariantId } from "../types.js";

export type SelectionStrategy = "thompson" | "greedy";

export interface SamplerChoice {
  readonly variant: VariantId;
  // The draw (thompson) or mean (greedy) that won, on the posterior's reward
  // scale ([0, 1] for a Beta arm, unbounded for a Normal arm).
  readonly sampledReward: number;
}

export class ThompsonSampler {
  private readonly strategy: SelectionStrategy;

  constructor(strategy: SelectionStrategy = "thompson") {
    this.strategy = strategy;
  }

  // Choose a variant from the candidate posteriors. Thompson draws once from
  // each posterior; greedy reads each posterior mean. The maximum wins; ties go
  // to the first candidate in iteration order, so a fixed seed is reproducible.
  select(posteriors: ReadonlyMap<VariantId, Posterior>, rnd: () => number): SamplerChoice {
    if (posteriors.size === 0) {
      throw new BayesDecideError("INVALID_STATE", "cannot select from zero variants.");
    }
    let bestVariant: VariantId | undefined;
    let bestValue = Number.NEGATIVE_INFINITY;
    for (const [variant, posterior] of posteriors) {
      const value = this.strategy === "thompson" ? posterior.sample(rnd) : posterior.mean();
      if (value > bestValue) {
        bestValue = value;
        bestVariant = variant;
      }
    }
    return { variant: bestVariant as VariantId, sampledReward: bestValue };
  }
}
