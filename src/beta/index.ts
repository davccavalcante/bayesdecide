// The Beta-Bernoulli posterior over a reward probability. Each variant keeps one
// of these: a Beta(alpha, beta) belief over the probability that the variant
// earns a positive outcome. Conjugacy makes every update a single addition, so
// the belief is exact and costs O(1) per observation, no sampling, no inference
// latency. Continuous rewards in [0, 1] are folded in as fractional evidence:
// reward r adds r to alpha and 1 - r to beta, the standard treatment for
// LLM-as-judge scores.

import { BayesDecideError } from "../errors.js";
import { betaCdf, betaQuantile } from "../mathspecial.js";
import { sampleBeta } from "../rng.js";

export interface BetaPrior {
  // Pseudo-successes before any evidence. Must be positive.
  readonly alpha: number;
  // Pseudo-failures before any evidence. Must be positive.
  readonly beta: number;
}

// Beta(1, 1), the uniform prior: every reward rate equally likely a priori.
export const UNIFORM_PRIOR: BetaPrior = { alpha: 1, beta: 1 };

// Beta(0.5, 0.5), the Jeffreys reference prior for a Bernoulli rate.
export const JEFFREYS_PRIOR: BetaPrior = { alpha: 0.5, beta: 0.5 };

// An informative optimistic prior, useful when a fresh variant is expected to
// mostly succeed: Beta(8, 2) centres the belief near 0.8 with modest weight.
export const OPTIMISTIC_PRIOR: BetaPrior = { alpha: 8, beta: 2 };

export interface BetaSnapshot {
  readonly alpha: number;
  readonly beta: number;
}

function assertPrior(prior: BetaPrior): void {
  if (
    !Number.isFinite(prior.alpha) ||
    !Number.isFinite(prior.beta) ||
    !(prior.alpha > 0) ||
    !(prior.beta > 0)
  ) {
    throw new BayesDecideError(
      "INVALID_PRIOR",
      "Beta prior requires a positive, finite alpha and beta.",
    );
  }
}

export class BetaPosterior {
  private a: number;
  private b: number;
  private readonly priorA: number;
  private readonly priorB: number;

  constructor(prior: BetaPrior = UNIFORM_PRIOR) {
    assertPrior(prior);
    this.a = prior.alpha;
    this.b = prior.beta;
    this.priorA = prior.alpha;
    this.priorB = prior.beta;
  }

  get alpha(): number {
    return this.a;
  }

  get beta(): number {
    return this.b;
  }

  // Conjugate update: a success adds `weight` to alpha, a failure to beta. The
  // weight defaults to one; values in (0, 1) support fractional or decayed
  // evidence.
  observe(success: boolean, weight = 1): void {
    if (!Number.isFinite(weight) || !(weight >= 0)) {
      throw new BayesDecideError(
        "INVALID_OBSERVATION",
        "observation weight must be a non-negative finite number.",
      );
    }
    if (success) this.a += weight;
    else this.b += weight;
  }

  // Fold a reward in [0, 1] in as fractional evidence: r to alpha, 1 - r to beta.
  // A binary outcome is the special case r in {0, 1}.
  observeReward(reward: number): void {
    if (!Number.isFinite(reward) || reward < 0 || reward > 1) {
      throw new BayesDecideError(
        "INVALID_OBSERVATION",
        "reward must be a finite number in [0, 1].",
      );
    }
    this.a += reward;
    this.b += 1 - reward;
  }

  // Posterior mean, the point estimate of the reward probability.
  mean(): number {
    return this.a / (this.a + this.b);
  }

  // Posterior variance, a measure of how uncertain the belief still is.
  variance(): number {
    const sum = this.a + this.b;
    return (this.a * this.b) / (sum * sum * (sum + 1));
  }

  // Posterior mode, defined for alpha and beta greater than one.
  mode(): number {
    if (this.a > 1 && this.b > 1) return (this.a - 1) / (this.a + this.b - 2);
    return this.mean();
  }

  // Total evidence accumulated, prior plus observations.
  strength(): number {
    return this.a + this.b;
  }

  // A Thompson-sampling draw from the posterior over the reward probability.
  sample(rnd: () => number): number {
    return sampleBeta(rnd, this.a, this.b);
  }

  // Posterior CDF at x: P(reward rate <= x).
  cdf(x: number): number {
    return betaCdf(x, this.a, this.b);
  }

  // Posterior quantile (inverse CDF) at probability p.
  quantile(p: number): number {
    return betaQuantile(p, this.a, this.b);
  }

  // Equal-tailed credible interval at the given level (default 95 percent).
  credibleInterval(level = 0.95): readonly [number, number] {
    if (!(level > 0) || !(level < 1)) {
      throw new BayesDecideError("INVALID_CONFIG", "credible level must lie in (0, 1).");
    }
    const tail = (1 - level) / 2;
    return [this.quantile(tail), this.quantile(1 - tail)];
  }

  // Relax the accumulated evidence toward the prior by `factor` in [0, 1], used
  // for time-decay so stale outcomes lose weight. A factor of one keeps all
  // evidence; zero resets to the prior. The posterior never decays below the
  // prior, so it stays a valid distribution.
  decayToward(factor: number): void {
    if (!Number.isFinite(factor) || !(factor >= 0) || !(factor <= 1)) {
      throw new BayesDecideError("INVALID_CONFIG", "decay factor must lie in [0, 1].");
    }
    this.a = this.priorA + (this.a - this.priorA) * factor;
    this.b = this.priorB + (this.b - this.priorB) * factor;
  }

  reset(): void {
    this.a = this.priorA;
    this.b = this.priorB;
  }

  snapshot(): BetaSnapshot {
    return { alpha: this.a, beta: this.b };
  }

  static fromSnapshot(snapshot: BetaSnapshot, prior: BetaPrior = UNIFORM_PRIOR): BetaPosterior {
    if (
      !Number.isFinite(snapshot.alpha) ||
      !Number.isFinite(snapshot.beta) ||
      !(snapshot.alpha > 0) ||
      !(snapshot.beta > 0)
    ) {
      throw new BayesDecideError(
        "INVALID_SNAPSHOT",
        "Beta snapshot requires a positive, finite alpha and beta.",
      );
    }
    const posterior = new BetaPosterior(prior);
    posterior.a = snapshot.alpha;
    posterior.b = snapshot.beta;
    return posterior;
  }
}
