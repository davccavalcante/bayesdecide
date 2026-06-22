// BayesDecide, the facade. It wires the variant registry, the posterior store,
// the Thompson sampler, best-arm identification, and the sequential promotion
// rule into one experiment. The experiment answers a single question per query:
// given everything we have learned, which prompt variant should serve this
// request? It routes more traffic to the variant that looks best while staying
// calibrated, and it knows when the evidence is decisive enough to promote a
// winner, instead of waiting for a fixed-N A/B test to finish.

import { leadingArm, probabilityBest as probabilityBestOf } from "./bestarm/index.js";
import type { DecayConfig } from "./decay/index.js";
import { BayesDecideError } from "./errors.js";
import { decideStop, type StoppingConfig } from "./promotion/index.js";
import { type RegisteredVariant, type VariantConfig, VariantRegistry } from "./registry/index.js";
import { mulberry32 } from "./rng.js";
import { type SelectionStrategy, ThompsonSampler } from "./sampler/index.js";
import { decideStopAnytimeValid } from "./sequential/index.js";
import {
  DEFAULT_COHORT,
  PosteriorStore,
  type PosteriorStoreConfig,
  type PosteriorStoreSnapshot,
  type RewardPrior,
} from "./store/index.js";
import type {
  Cohort,
  ExperimentDecision,
  ExperimentObserver,
  Reward,
  RewardModel,
  Selection,
  VariantId,
  VariantReport,
} from "./types.js";

export interface ExperimentConfig {
  // Initial variants (arms) to register; more can be added later.
  readonly variants?: readonly VariantConfig[];
  // Reward model: "bernoulli" (a Beta posterior over a reward in [0, 1], the
  // default) or "normal" (a Gaussian posterior over an unbounded continuous
  // metric such as latency, cost, or a rubric score whose variance matters).
  readonly rewardModel?: RewardModel;
  // Default prior over the reward for every variant. Must match the reward
  // model: a Beta prior for "bernoulli", a Normal-inverse-Gamma prior for
  // "normal".
  readonly prior?: RewardPrior;
  // Per-variant prior overrides, so each variant starts from its own belief.
  readonly perVariantPrior?: Readonly<Record<VariantId, RewardPrior>>;
  // Selection strategy: "thompson" (a posterior draw that explores) or "greedy"
  // (the posterior mean, pure exploitation). Defaults to "thompson".
  readonly strategy?: SelectionStrategy;
  // Stopping rule: "bayesian" (stop when the posterior probability of being best
  // clears `confidence`, a sound decision heuristic) or "anytime-valid" (a
  // confidence-sequence test whose error rate holds under unlimited peeking,
  // bernoulli model only, requires decay disabled). Defaults to "bayesian".
  readonly stopping?: "bayesian" | "anytime-valid";
  // Promote a winner when its probability of being best clears this. Default 0.95.
  readonly confidence?: number;
  // Error level for the "anytime-valid" stopping rule. Defaults to 1 - confidence.
  readonly alpha?: number;
  // Do not promote before this many total trials in a cohort. Default 0.
  readonly minTrials?: number;
  // Force a decision once this many total trials are observed. Default no cap.
  readonly maxTrials?: number;
  // Monte Carlo draws used to estimate probability of best. Default 2000.
  readonly bestArmDraws?: number;
  // Time-decay config, or false to disable it. Disabled by default.
  readonly decay?: DecayConfig | false;
  // Seed for the generator; omit for a non-deterministic experiment.
  readonly seed?: number;
  // Clock for decay timing. Defaults to Date.now.
  readonly clock?: () => number;
  // Optional observer for telemetry and governance. Errors never break a decision.
  readonly observer?: ExperimentObserver;
}

const DEFAULT_BEST_ARM_DRAWS = 2000;

export class Experiment {
  private readonly registry = new VariantRegistry();
  private readonly store: PosteriorStore;
  private readonly sampler: ThompsonSampler;
  private readonly stopping: StoppingConfig;
  private readonly stoppingMode: "bayesian" | "anytime-valid";
  private readonly alpha: number;
  private readonly bestArmDraws: number;
  private readonly rnd: () => number;
  private readonly observer: ExperimentObserver | undefined;

  constructor(config: ExperimentConfig = {}) {
    this.rnd = config.seed === undefined ? Math.random : mulberry32(config.seed);
    this.observer = config.observer;
    this.bestArmDraws = config.bestArmDraws ?? DEFAULT_BEST_ARM_DRAWS;
    this.sampler = new ThompsonSampler(config.strategy ?? "thompson");
    this.stoppingMode = config.stopping ?? "bayesian";
    this.alpha = config.alpha ?? 1 - (config.confidence ?? 0.95);
    if (this.stoppingMode === "anytime-valid") {
      if ((config.rewardModel ?? "bernoulli") !== "bernoulli") {
        throw new BayesDecideError(
          "INVALID_CONFIG",
          "anytime-valid stopping supports the bernoulli reward model only.",
        );
      }
      if (config.decay) {
        throw new BayesDecideError(
          "INVALID_CONFIG",
          "anytime-valid stopping requires time-decay to be disabled.",
        );
      }
    }
    this.stopping = {
      ...(config.confidence !== undefined ? { confidence: config.confidence } : {}),
      ...(config.minTrials !== undefined ? { minTrials: config.minTrials } : {}),
      ...(config.maxTrials !== undefined ? { maxTrials: config.maxTrials } : {}),
    };

    const storeConfig: PosteriorStoreConfig = {
      model: config.rewardModel ?? "bernoulli",
      ...(config.prior !== undefined ? { prior: config.prior } : {}),
      perVariantPrior: config.perVariantPrior ?? {},
      ...(config.clock ? { clock: config.clock } : {}),
      ...(config.decay ? { halfLifeMs: config.decay.halfLifeMs } : {}),
    };
    this.store = new PosteriorStore(storeConfig);

    for (const variant of config.variants ?? []) this.addVariant(variant);
  }

  // Register a variant (arm) under test.
  addVariant(config: VariantConfig): RegisteredVariant {
    return this.registry.add(config);
  }

  // The registered variants.
  variants(): RegisteredVariant[] {
    return this.registry.list();
  }

  // Choose a variant to serve this query by Thompson sampling among the
  // registered variants for the cohort.
  select(cohort: Cohort = DEFAULT_COHORT): Selection {
    const ids = this.registry.ids();
    const posteriors = this.store.posteriorsFor(ids, cohort);
    const choice = this.sampler.select(posteriors, this.rnd);
    const selection: Selection = {
      variant: choice.variant,
      cohort,
      sampledReward: choice.sampledReward,
    };
    this.emitSelect(selection);
    return selection;
  }

  // Fold an observed reward into the variant's belief for the cohort. For the
  // "bernoulli" model the reward is in [0, 1]; for the "normal" model it is the
  // raw continuous metric.
  observe(variant: VariantId, reward: Reward, cohort: Cohort = DEFAULT_COHORT): void {
    if (!this.registry.has(variant)) {
      this.registry.get(variant); // throws INVALID_VARIANT with a clear message
    }
    this.store.observe(variant, cohort, reward);
    if (this.observer?.onObserve) {
      try {
        this.observer.onObserve(variant, cohort, reward);
      } catch {
        // An observer is for telemetry and governance, never load-bearing.
      }
    }
  }

  // The one-call path: select a variant, run it, score the output, and fold the
  // reward back in. Returns the chosen variant, its output, and the reward.
  async pull<T>(
    run: (variant: VariantId) => Promise<T> | T,
    score: (output: T, variant: VariantId) => Reward | Promise<Reward>,
    cohort: Cohort = DEFAULT_COHORT,
  ): Promise<{ variant: VariantId; output: T; reward: Reward }> {
    const { variant } = this.select(cohort);
    const output = await run(variant);
    const reward = await score(output, variant);
    this.observe(variant, reward, cohort);
    return { variant, output, reward };
  }

  // Posterior probability that each variant is the best arm, for the cohort.
  probabilityBest(cohort: Cohort = DEFAULT_COHORT): Record<VariantId, number> {
    const ids = this.registry.ids();
    const posteriors = this.store.posteriorsFor(ids, cohort);
    const map = probabilityBestOf(posteriors, this.rnd, this.bestArmDraws);
    const out: Record<VariantId, number> = {};
    for (const [variant, p] of map) out[variant] = p;
    return out;
  }

  // The leading variant by posterior mean, for the cohort.
  best(cohort: Cohort = DEFAULT_COHORT): VariantId | null {
    const ids = this.registry.ids();
    return leadingArm(this.store.posteriorsFor(ids, cohort));
  }

  // A per-variant report for the cohort, best-first by posterior mean.
  report(cohort: Cohort = DEFAULT_COHORT, level = 0.95): VariantReport[] {
    const ids = this.registry.ids();
    const posteriors = this.store.posteriorsFor(ids, cohort);
    const pBest = probabilityBestOf(posteriors, this.rnd, this.bestArmDraws);
    const reports: VariantReport[] = [];
    for (const variant of ids) {
      const posterior = posteriors.get(variant);
      if (!posterior) continue;
      const label = this.registry.get(variant).label;
      reports.push({
        variant,
        ...(label !== undefined ? { label } : {}),
        mean: posterior.mean(),
        credibleInterval: posterior.credibleInterval(level),
        strength: posterior.strength(),
        trials: this.store.trialsOf(variant, cohort),
        probabilityBest: pBest.get(variant) ?? 0,
      });
    }
    reports.sort((a, b) => b.mean - a.mean);
    return reports;
  }

  // The sequential stopping decision for the cohort: is the evidence decisive
  // enough to promote a winner?
  decide(cohort: Cohort = DEFAULT_COHORT): ExperimentDecision {
    const ids = this.registry.ids();
    const decision =
      this.stoppingMode === "anytime-valid"
        ? decideStopAnytimeValid(this.store.evidenceFor(ids, cohort), {
            alpha: this.alpha,
            ...(this.stopping.minTrials !== undefined
              ? { minTrials: this.stopping.minTrials }
              : {}),
            ...(this.stopping.maxTrials !== undefined
              ? { maxTrials: this.stopping.maxTrials }
              : {}),
          })
        : decideStop(
            probabilityBestOf(this.store.posteriorsFor(ids, cohort), this.rnd, this.bestArmDraws),
            this.store.totalTrials(ids, cohort),
            this.stopping,
          );
    if (this.observer?.onDecision) {
      try {
        this.observer.onDecision(decision, cohort);
      } catch {
        // An observer is for telemetry and governance, never load-bearing.
      }
    }
    return decision;
  }

  // The promotion engine, advisory by design: it returns the winning variant if
  // the experiment has reached a stopping condition, otherwise null. It never
  // mutates the experiment or routes traffic on its own; acting on the winner is
  // the caller's decision, so a human or policy stays in the loop.
  promote(cohort: Cohort = DEFAULT_COHORT): VariantId | null {
    const decision = this.decide(cohort);
    return decision.done ? decision.best : null;
  }

  snapshot(): PosteriorStoreSnapshot {
    return this.store.snapshot();
  }

  load(snapshot: PosteriorStoreSnapshot): void {
    this.store.load(snapshot);
  }

  reset(): void {
    this.store.reset();
  }

  private emitSelect(selection: Selection): void {
    if (this.observer?.onSelect) {
      try {
        this.observer.onSelect(selection);
      } catch {
        // An observer is for telemetry and governance, never load-bearing.
      }
    }
  }
}

export function createExperiment(config?: ExperimentConfig): Experiment {
  return new Experiment(config);
}

export type {
  PromptRouter,
  PromptRouterConfig,
  PromptRunResult,
  RoutedPrompt,
} from "./adapter/index.js";
export { createPromptRouter } from "./adapter/index.js";
export { leadingArm, probabilityBest } from "./bestarm/index.js";
export type { BetaPrior, BetaSnapshot } from "./beta/index.js";
export { BetaPosterior, JEFFREYS_PRIOR, OPTIMISTIC_PRIOR, UNIFORM_PRIOR } from "./beta/index.js";
export type { AccelerationConfig, AccelerationResult } from "./calculator/index.js";
export { estimateAcceleration } from "./calculator/index.js";
export type { DecayConfig } from "./decay/index.js";
export { decayFactor } from "./decay/index.js";
export type { BayesDecideErrorCode } from "./errors.js";
export { BayesDecideError } from "./errors.js";
export type { Scorer } from "./evaluator/index.js";
export { binary, clampReward, fromThreshold, normalize } from "./evaluator/index.js";
export type { NormalInverseGammaPrior, NormalSnapshot } from "./normal/index.js";
export { NORMAL_PRIOR, NormalPosterior } from "./normal/index.js";
export { decideStop, type StoppingConfig } from "./promotion/index.js";
export type { RegisteredVariant, VariantConfig } from "./registry/index.js";
export { VariantRegistry } from "./registry/index.js";
export type { SamplerChoice, SelectionStrategy } from "./sampler/index.js";
export { ThompsonSampler } from "./sampler/index.js";
export type {
  AnytimeValidConfig,
  ArmEvidence,
  ConfidenceSequenceConfig,
} from "./sequential/index.js";
export { confidenceSequence, decideStopAnytimeValid } from "./sequential/index.js";
export {
  DEFAULT_COHORT,
  PosteriorStore,
  type PosteriorStoreConfig,
  type PosteriorStoreSnapshot,
  type RewardPrior,
  type StoredPosterior,
} from "./store/index.js";
export type {
  Cohort,
  DecideReason,
  ExperimentDecision,
  ExperimentObserver,
  Posterior,
  Reward,
  RewardModel,
  Selection,
  VariantId,
  VariantReport,
} from "./types.js";
