// Outcome evaluation helpers. The reward a variant earns on a query can come
// from a binary success flag, a continuous score (an LLM-as-judge rubric, a
// thumbs-up rate), or a threshold on any metric. These helpers map those into
// the reward in [0, 1] the posterior consumes, so the caller never has to think
// about the conjugate update.

import { BayesDecideError } from "../errors.js";
import type { Reward } from "../types.js";

// Score any output into a reward in [0, 1].
export type Scorer<T> = (output: T) => Reward;

// A binary outcome as a reward: success is 1, failure is 0.
export function binary(success: boolean): Reward {
  return success ? 1 : 0;
}

// Clamp an arbitrary score into the valid reward range [0, 1].
export function clampReward(value: number): Reward {
  if (!Number.isFinite(value)) {
    throw new BayesDecideError("INVALID_OBSERVATION", "reward score must be a finite number.");
  }
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

// Map a metric to a reward by a threshold: at or above the threshold is 1, below
// is 0. Useful when an LLM-as-judge returns a 1-to-5 score and you accept 4+.
export function fromThreshold(score: number, threshold: number): Reward {
  if (!Number.isFinite(score) || !Number.isFinite(threshold)) {
    throw new BayesDecideError("INVALID_OBSERVATION", "score and threshold must be finite.");
  }
  return score >= threshold ? 1 : 0;
}

// Map a metric in a known range [min, max] onto a reward in [0, 1] linearly.
export function normalize(value: number, min: number, max: number): Reward {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || !(max > min)) {
    throw new BayesDecideError(
      "INVALID_OBSERVATION",
      "normalize requires finite value and a range with max greater than min.",
    );
  }
  return clampReward((value - min) / (max - min));
}
