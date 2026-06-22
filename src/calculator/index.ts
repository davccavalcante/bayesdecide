// The acceleration calculator, the adoption lever that answers one question in
// numbers: how much faster does a Bayesian bandit reach the winner than a fixed,
// uniform A/B test on the same traffic? It runs the real Thompson bandit against
// a known set of true reward rates, measures its realized regret and traffic
// allocation, and compares both to a uniform equal-split baseline whose regret
// is fixed by the rate gaps. Every number is the product of real execution, not
// a closed-form guess, so the same function backs the CLI and the docs.

import { BayesDecideError } from "../errors.js";
import { createExperiment } from "../index.js";
import { mulberry32 } from "../rng.js";
import type { DecideReason } from "../types.js";

export interface AccelerationConfig {
  // The true reward rate of each variant, in [0, 1]. At least two.
  readonly trueRates: readonly number[];
  // Number of queries to simulate. Defaults to 2000.
  readonly queries?: number;
  // Seed for reproducibility. Defaults to 1.
  readonly seed?: number;
  // Stopping confidence for the bandit. Defaults to 0.95.
  readonly confidence?: number;
  // Optional variant labels; defaults to variant-A, variant-B, and so on.
  readonly labels?: readonly string[];
}

export interface AccelerationResult {
  readonly queries: number;
  readonly variants: number;
  readonly trueBest: string;
  readonly adaptive: {
    // Fraction of traffic the bandit sent to the truly best variant.
    readonly bestVariantShare: number;
    // Realized cumulative regret of the bandit.
    readonly regret: number;
    readonly decision: {
      readonly done: boolean;
      readonly winner: string | null;
      readonly probabilityBest: number;
      readonly reason: DecideReason;
    };
  };
  readonly uniform: {
    readonly bestVariantShare: number;
    // Expected cumulative regret of a uniform equal-split A/B test.
    readonly regret: number;
  };
  // Fraction of the uniform test's regret the bandit avoids, in [0, 1].
  readonly regretReduction: number;
}

// Run the bandit-versus-uniform comparison and return the raw measured numbers.
export function estimateAcceleration(config: AccelerationConfig): AccelerationResult {
  const rates = config.trueRates;
  if (rates.length < 2) {
    throw new BayesDecideError("INVALID_CONFIG", "trueRates needs at least two variants.");
  }
  for (const rate of rates) {
    if (!(rate >= 0) || !(rate <= 1)) {
      throw new BayesDecideError("INVALID_CONFIG", "every true rate must lie in [0, 1].");
    }
  }
  const queries = config.queries ?? 2000;
  if (!Number.isInteger(queries) || queries < 1) {
    throw new BayesDecideError("INVALID_CONFIG", "queries must be a positive integer.");
  }
  const seed = config.seed ?? 1;
  const confidence = config.confidence ?? 0.95;

  const ids = rates.map(
    (_, i) => config.labels?.[i] ?? `variant-${String.fromCharCode(65 + (i % 26))}`,
  );
  const bestRate = Math.max(...rates);
  const trueBest = ids[rates.indexOf(bestRate)] as string;

  const outcomeRng = mulberry32(seed);
  const experiment = createExperiment({
    seed: seed + 1,
    variants: ids.map((id) => ({ id })),
    confidence,
  });
  const pulls = new Map<string, number>(ids.map((id) => [id, 0]));
  let adaptiveRegret = 0;
  for (let q = 0; q < queries; q += 1) {
    const { variant } = experiment.select();
    pulls.set(variant, (pulls.get(variant) as number) + 1);
    const rate = rates[ids.indexOf(variant)] as number;
    experiment.observe(variant, outcomeRng() < rate ? 1 : 0);
    adaptiveRegret += bestRate - rate;
  }
  const decision = experiment.decide();
  const bestPulls = pulls.get(trueBest) as number;

  const perVariant = queries / rates.length;
  const uniformRegret = perVariant * rates.reduce((sum, r) => sum + (bestRate - r), 0);
  const regretReduction = uniformRegret > 0 ? (uniformRegret - adaptiveRegret) / uniformRegret : 0;

  return {
    queries,
    variants: rates.length,
    trueBest,
    adaptive: {
      bestVariantShare: bestPulls / queries,
      regret: adaptiveRegret,
      decision: {
        done: decision.done,
        winner: decision.best,
        probabilityBest: decision.probabilityBest,
        reason: decision.reason,
      },
    },
    uniform: {
      bestVariantShare: 1 / rates.length,
      regret: uniformRegret,
    },
    regretReduction,
  };
}
