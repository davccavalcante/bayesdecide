// Shared types for the BayesDecide bandit surface.

// The reward model a variant's posterior follows: "bernoulli" (a Beta posterior
// over a reward in [0, 1]) or "normal" (a Gaussian posterior over an unbounded
// continuous reward such as latency or cost).
export type RewardModel = "bernoulli" | "normal";

// The read surface every posterior exposes, so the sampler, best-arm
// identification, and the report work the same over a Beta or a Normal arm.
export interface Posterior {
  // A Thompson draw from the posterior over the reward.
  sample(rnd: () => number): number;
  // The posterior mean reward.
  mean(): number;
  // An equal-tailed credible interval on the reward at the given level.
  credibleInterval(level?: number): readonly [number, number];
  // Total evidence accumulated, prior plus observations.
  strength(): number;
}

// A variant (arm) identifier, chosen by the caller, for example a prompt id.
export type VariantId = string;

// A cohort (context bucket) identifier. Conditioning beliefs on the cohort gives
// a per-cohort categorical context: each cohort keeps its own posteriors, the
// discrete form of a contextual bandit. The default cohort is used when no
// context is supplied.
export type Cohort = string;

// The reward observed for a variant on one query, in [0, 1]: 0 or 1 for a binary
// outcome, any value in between for a continuous score such as an LLM-as-judge
// rubric.
export type Reward = number;

// The outcome of one Thompson selection.
export interface Selection {
  readonly variant: VariantId;
  readonly cohort: Cohort;
  // The posterior draw (thompson) or mean (greedy) that won the selection. In
  // [0, 1] for the bernoulli model, the raw reward scale for the normal model.
  readonly sampledReward: number;
}

// A per-variant posterior summary.
export interface VariantReport {
  readonly variant: VariantId;
  readonly label?: string;
  // Posterior mean reward, the point estimate.
  readonly mean: number;
  // Equal-tailed credible interval on the reward at the report level.
  readonly credibleInterval: readonly [number, number];
  // Total evidence accumulated, prior plus observed reward weight.
  readonly strength: number;
  // Number of observed trials for this variant.
  readonly trials: number;
  // Posterior probability that this variant is the best arm, in [0, 1].
  readonly probabilityBest: number;
}

// Why the experiment decided to stop or keep running.
export type DecideReason =
  | "winner-found"
  | "min-trials-not-reached"
  | "max-trials-reached"
  | "inconclusive"
  | "no-variants";

// The result of the sequential stopping rule.
export interface ExperimentDecision {
  // Whether the experiment has reached a stopping condition.
  readonly done: boolean;
  // The leading variant, or null when there are no variants.
  readonly best: VariantId | null;
  // The posterior probability that `best` is the best arm.
  readonly probabilityBest: number;
  // Total trials observed across all variants in this cohort.
  readonly trials: number;
  readonly reason: DecideReason;
}

// An optional observer notified of selections, observations, and decisions, the
// seam for telemetry and governance. The experiment never lets an observer error
// break a decision.
export interface ExperimentObserver {
  readonly onSelect?: (selection: Selection) => void;
  readonly onObserve?: (variant: VariantId, cohort: Cohort, reward: Reward) => void;
  readonly onDecision?: (decision: ExperimentDecision, cohort: Cohort) => void;
}
