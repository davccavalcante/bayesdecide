// The promotion engine, the sequential stopping rule. A fixed-N A/B test waits
// for a predetermined sample size before it will call a winner. This stops the
// moment the evidence is decisive: when the posterior probability that the
// leading variant is best clears a confidence threshold, the experiment is done
// and the leader is promoted. A minimum-trials floor avoids declaring a winner
// on a lucky streak, and an optional maximum-trials cap forces a decision so an
// experiment cannot run forever.

import { BayesDecideError } from "../errors.js";
import type { DecideReason, ExperimentDecision, VariantId } from "../types.js";

export interface StoppingConfig {
  // Stop and declare a winner when its posterior probability of being best
  // reaches this level. Defaults to 0.95.
  readonly confidence?: number;
  // Do not stop before this many total trials across the cohort. Defaults to 0.
  readonly minTrials?: number;
  // Force a stop once this many total trials are observed, taking the current
  // leader. Defaults to no cap.
  readonly maxTrials?: number;
}

const DEFAULT_CONFIDENCE = 0.95;

// Apply the stopping rule given the per-variant probability-of-best and the
// total observed trials. Returns the decision the experiment acts on.
export function decideStop(
  probabilityBest: ReadonlyMap<VariantId, number>,
  totalTrials: number,
  config: StoppingConfig = {},
): ExperimentDecision {
  const confidence = config.confidence ?? DEFAULT_CONFIDENCE;
  if (!(confidence > 0) || !(confidence < 1)) {
    throw new BayesDecideError("INVALID_CONFIG", "stopping confidence must lie in (0, 1).");
  }
  const minTrials = config.minTrials ?? 0;
  const maxTrials = config.maxTrials ?? Number.POSITIVE_INFINITY;

  let leader: VariantId | null = null;
  let leaderP = -1;
  for (const [variant, p] of probabilityBest) {
    if (p > leaderP) {
      leaderP = p;
      leader = variant;
    }
  }

  if (leader === null) {
    return {
      done: false,
      best: null,
      probabilityBest: 0,
      trials: totalTrials,
      reason: "no-variants",
    };
  }

  let done = false;
  let reason: DecideReason;
  if (leaderP >= confidence && totalTrials >= minTrials) {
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

  return { done, best: leader, probabilityBest: leaderP, trials: totalTrials, reason };
}
