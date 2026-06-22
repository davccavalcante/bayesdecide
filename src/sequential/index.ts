// Anytime-valid sequential testing, the rigorous stopping rule. The Bayesian
// stopping rule in `./promotion` stops when the posterior probability of being
// best clears a threshold; that is a sound decision heuristic but it is not an
// error-controlled test, peeking at it repeatedly has no formal guarantee. This
// module gives the formal counterpart: a confidence sequence whose coverage
// holds uniformly over time, so you may peek after every single observation and
// still control the error rate. It is built on a Beta-Binomial mixture e-process
// and Ville's inequality, which bounds the probability that the running e-value
// ever exceeds 1/alpha by alpha. Exact for binary rewards in {0, 1}; for
// fractional rewards in [0, 1] it is a close approximation. Zero dependencies,
// it reuses the package's own log-Beta function.

import { BayesDecideError } from "../errors.js";
import { betaln } from "../mathspecial.js";
import type { DecideReason, ExperimentDecision, VariantId } from "../types.js";

// The raw, data-only evidence for one arm: the sum of observed rewards and the
// number of trials. The confidence sequence is a frequentist construct on the
// data, so this is the empirical evidence, not the prior-blended posterior.
export interface ArmEvidence {
  readonly successes: number;
  readonly trials: number;
}

export interface ConfidenceSequenceConfig {
  // Error level. The interval covers the true mean with probability at least
  // 1 - alpha, uniformly over all sample sizes. Defaults to 0.05.
  readonly alpha?: number;
  // Mixing prior for the e-process, a Beta(mixA, mixB). The mixture must be
  // fixed in advance for the e-process to be valid. Defaults to Beta(1, 1).
  readonly mixA?: number;
  readonly mixB?: number;
}

const DEFAULT_ALPHA = 0.05;
const EPS = 1e-9;

// Log of the Beta-Binomial mixture e-value against the point null mean p0. Under
// H0 (true mean is p0) this is a test martingale, so by Ville's inequality the
// probability it ever reaches 1/alpha is at most alpha. Large when p0 is far
// from the empirical mean, small near it.
function logEvalue(
  successes: number,
  trials: number,
  p0: number,
  mixA: number,
  mixB: number,
): number {
  const failures = trials - successes;
  const logMixture = betaln(mixA + successes, mixB + failures) - betaln(mixA, mixB);
  const logNull = successes * Math.log(p0) + failures * Math.log(1 - p0);
  return logMixture - logNull;
}

// Find the root of logEvalue(p0) = threshold on one side of the empirical mean,
// by bisection. `low` and `high` bracket the root.
function solveBoundary(
  successes: number,
  trials: number,
  threshold: number,
  low: number,
  high: number,
  mixA: number,
  mixB: number,
): number {
  let lo = low;
  let hi = high;
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    const value = logEvalue(successes, trials, mid, mixA, mixB);
    // logEvalue is U-shaped with its minimum at the empirical mean. On the lower
    // side it decreases toward the mean; on the upper side it increases. The
    // caller orders (lo, hi) so that the root lies between them by sign.
    if (value > threshold) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

// The anytime-valid confidence sequence for one arm's mean reward, an interval
// that covers the true mean with probability at least 1 - alpha uniformly over
// time. Widest with no data, shrinking as evidence accrues.
export function confidenceSequence(
  evidence: ArmEvidence,
  config: ConfidenceSequenceConfig = {},
): readonly [number, number] {
  const alpha = config.alpha ?? DEFAULT_ALPHA;
  if (!(alpha > 0) || !(alpha < 1)) {
    throw new BayesDecideError("INVALID_CONFIG", "alpha must lie in (0, 1).");
  }
  const { successes, trials } = evidence;
  if (
    !Number.isFinite(successes) ||
    !Number.isInteger(trials) ||
    trials < 0 ||
    successes < -EPS ||
    successes > trials + EPS
  ) {
    throw new BayesDecideError("INVALID_OBSERVATION", "malformed arm evidence.");
  }
  if (trials === 0) return [0, 1];

  const mixA = config.mixA ?? 1;
  const mixB = config.mixB ?? 1;
  const threshold = Math.log(1 / alpha);
  const mean = successes / trials;

  // The empirical mean sits at the bottom of the U; the interval is the set of
  // p0 whose e-value stays at or below 1/alpha. If even the bottom exceeds the
  // threshold the interval collapses to the point estimate.
  if (
    logEvalue(successes, trials, Math.min(Math.max(mean, EPS), 1 - EPS), mixA, mixB) >= threshold
  ) {
    return [mean, mean];
  }

  const lower =
    successes <= EPS ? 0 : solveBoundary(successes, trials, threshold, EPS, mean, mixA, mixB);
  const upper =
    trials - successes <= EPS
      ? 1
      : solveBoundary(successes, trials, threshold, 1 - EPS, mean, mixA, mixB);
  return [lower, upper];
}

export interface AnytimeValidConfig extends ConfidenceSequenceConfig {
  // Do not stop before this many total trials across the cohort. Defaults to 0.
  readonly minTrials?: number;
  // Force a stop once this many total trials are observed. Defaults to no cap.
  readonly maxTrials?: number;
}

// The anytime-valid best-arm stopping rule. It declares a winner only when the
// leader's confidence-sequence lower bound exceeds every other arm's upper
// bound, which, by the uniform coverage of the sequences, controls the chance of
// promoting the wrong arm at alpha no matter how often it is checked.
export function decideStopAnytimeValid(
  evidence: ReadonlyMap<VariantId, ArmEvidence>,
  config: AnytimeValidConfig = {},
): ExperimentDecision {
  const alpha = config.alpha ?? DEFAULT_ALPHA;
  const minTrials = config.minTrials ?? 0;
  const maxTrials = config.maxTrials ?? Number.POSITIVE_INFINITY;

  let totalTrials = 0;
  let leader: VariantId | null = null;
  let leaderMean = -1;
  const intervals = new Map<VariantId, readonly [number, number]>();
  for (const [variant, arm] of evidence) {
    totalTrials += arm.trials;
    intervals.set(variant, confidenceSequence(arm, config));
    const mean = arm.trials === 0 ? 0 : arm.successes / arm.trials;
    if (mean > leaderMean) {
      leaderMean = mean;
      leader = variant;
    }
  }

  if (leader === null) {
    return { done: false, best: null, probabilityBest: 0, trials: 0, reason: "no-variants" };
  }

  const leaderLow = (intervals.get(leader) as readonly [number, number])[0];
  let separated = true;
  for (const [variant, [, high]] of intervals) {
    if (variant !== leader && leaderLow <= high) {
      separated = false;
      break;
    }
  }

  let done = false;
  let reason: DecideReason;
  if (separated && totalTrials >= minTrials) {
    done = true;
    reason = "winner-found";
  } else if (totalTrials >= maxTrials) {
    done = true;
    reason = "max-trials-reached";
  } else if (totalTrials < minTrials) {
    reason = "min-trials-not-reached";
  } else {
    reason = "inconclusive";
  }

  // For an anytime-valid stop the guaranteed confidence is 1 - alpha, which is a
  // lower bound on the probability the leader is truly best; report it as such
  // when a winner is found, otherwise zero.
  const probabilityBest = done && reason === "winner-found" ? 1 - alpha : 0;
  return { done, best: leader, probabilityBest, trials: totalTrials, reason };
}
