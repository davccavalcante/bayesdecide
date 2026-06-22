// The Normal posterior over a continuous reward, the Gaussian arm. A Beta arm
// models a reward in [0, 1]; this models an unbounded continuous metric, a
// latency, a cost, a token count, or an LLM-as-judge score whose variance
// matters. It is a Normal-inverse-Gamma conjugate over the unknown mean and
// variance, updated online with Welford's algorithm so it never stores raw
// samples. The Thompson draw samples the variance from the inverse-Gamma and the
// mean from the Normal, which is the standard Bayesian (Gaussian Thompson)
// approach for continuous rewards. The credible interval on the mean is the
// exact Student-t interval, computed from the Beta quantile.

import { BayesDecideError } from "../errors.js";
import { betaQuantile } from "../mathspecial.js";
import { sampleGamma, standardNormal } from "../rng.js";

export interface NormalInverseGammaPrior {
  // Prior mean.
  readonly mean: number;
  // Prior pseudo-count for the mean (confidence in the prior mean). Positive.
  readonly pseudoCount: number;
  // Prior shape of the inverse-Gamma over the variance. Positive.
  readonly shape: number;
  // Prior scale of the inverse-Gamma over the variance. Positive.
  readonly scale: number;
}

// A weakly informative default: mean 0, one pseudo-observation, and a broad
// inverse-Gamma over the variance.
export const NORMAL_PRIOR: NormalInverseGammaPrior = {
  mean: 0,
  pseudoCount: 1,
  shape: 1,
  scale: 1,
};

export interface NormalSnapshot {
  // Number of observations.
  readonly count: number;
  // Running sample mean.
  readonly runningMean: number;
  // Running sum of squared deviations from the mean (Welford M2).
  readonly m2: number;
}

// The two-sided Student-t quantile with `df` degrees of freedom, derived from
// the Beta quantile via the identity df / (df + T^2) ~ Beta(df/2, 1/2).
function studentTQuantile(p: number, df: number): number {
  if (p === 0.5) return 0;
  const sign = p < 0.5 ? -1 : 1;
  const twoTailed = p < 0.5 ? 2 * p : 2 * (1 - p);
  const x = betaQuantile(twoTailed, df / 2, 0.5);
  if (x <= 0) return sign * Number.POSITIVE_INFINITY;
  return sign * Math.sqrt((df * (1 - x)) / x);
}

function assertPrior(prior: NormalInverseGammaPrior): void {
  if (
    !Number.isFinite(prior.mean) ||
    !(prior.pseudoCount > 0) ||
    !(prior.shape > 0) ||
    !(prior.scale > 0)
  ) {
    throw new BayesDecideError(
      "INVALID_PRIOR",
      "Normal-inverse-Gamma prior requires a finite mean and positive pseudoCount, shape, and scale.",
    );
  }
}

export class NormalPosterior {
  private n = 0;
  private runningMean = 0;
  private m2 = 0;
  private readonly prior: NormalInverseGammaPrior;

  constructor(prior: NormalInverseGammaPrior = NORMAL_PRIOR) {
    assertPrior(prior);
    this.prior = prior;
  }

  // Fold one continuous observation in via Welford's online update.
  observe(value: number): void {
    if (!Number.isFinite(value)) {
      throw new BayesDecideError("INVALID_OBSERVATION", "observation must be a finite number.");
    }
    this.n += 1;
    const delta = value - this.runningMean;
    this.runningMean += delta / this.n;
    this.m2 += delta * (value - this.runningMean);
  }

  get trials(): number {
    return this.n;
  }

  // The posterior parameters of the Normal-inverse-Gamma after the observations.
  private params(): { mean: number; pseudoCount: number; shape: number; scale: number } {
    const k0 = this.prior.pseudoCount;
    const kn = k0 + this.n;
    const mean = (k0 * this.prior.mean + this.n * this.runningMean) / kn;
    const shape = this.prior.shape + this.n / 2;
    const meanGap = this.runningMean - this.prior.mean;
    const scale = this.prior.scale + 0.5 * this.m2 + (k0 * this.n * meanGap * meanGap) / (2 * kn);
    return { mean, pseudoCount: kn, shape, scale };
  }

  // Posterior mean of the reward.
  mean(): number {
    return this.params().mean;
  }

  // Posterior variance of the reward mean (the variance of its Student-t).
  variance(): number {
    const { pseudoCount, shape, scale } = this.params();
    if (shape <= 1) return Number.POSITIVE_INFINITY;
    return scale / ((shape - 1) * pseudoCount);
  }

  // Total evidence accumulated, the posterior pseudo-count.
  strength(): number {
    return this.params().pseudoCount;
  }

  // A Thompson draw: sample the variance from the inverse-Gamma, then the mean
  // from the Normal, which together are a draw from the joint posterior.
  sample(rnd: () => number): number {
    const { mean, pseudoCount, shape, scale } = this.params();
    const gamma = sampleGamma(rnd, shape);
    const sigmaSquared = gamma > 0 ? scale / gamma : scale;
    return mean + standardNormal(rnd) * Math.sqrt(sigmaSquared / pseudoCount);
  }

  // Equal-tailed credible interval on the reward mean at the given level, the
  // exact Student-t interval.
  credibleInterval(level = 0.95): readonly [number, number] {
    if (!(level > 0) || !(level < 1)) {
      throw new BayesDecideError("INVALID_CONFIG", "credible level must lie in (0, 1).");
    }
    const { mean, pseudoCount, shape, scale } = this.params();
    const df = 2 * shape;
    const tScale = Math.sqrt(scale / (shape * pseudoCount));
    const tail = (1 - level) / 2;
    return [
      mean + studentTQuantile(tail, df) * tScale,
      mean + studentTQuantile(1 - tail, df) * tScale,
    ];
  }

  reset(): void {
    this.n = 0;
    this.runningMean = 0;
    this.m2 = 0;
  }

  snapshot(): NormalSnapshot {
    return { count: this.n, runningMean: this.runningMean, m2: this.m2 };
  }

  static fromSnapshot(
    snapshot: NormalSnapshot,
    prior: NormalInverseGammaPrior = NORMAL_PRIOR,
  ): NormalPosterior {
    if (
      !Number.isInteger(snapshot.count) ||
      snapshot.count < 0 ||
      !Number.isFinite(snapshot.runningMean) ||
      !Number.isFinite(snapshot.m2) ||
      snapshot.m2 < 0
    ) {
      throw new BayesDecideError("INVALID_SNAPSHOT", "malformed Normal snapshot.");
    }
    const posterior = new NormalPosterior(prior);
    posterior.n = snapshot.count;
    posterior.runningMean = snapshot.runningMean;
    posterior.m2 = snapshot.m2;
    return posterior;
  }
}
