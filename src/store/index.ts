// The posterior store, component four of the bandit. It keeps one posterior per
// (variant, cohort): the belief over the reward of a prompt variant for a given
// context bucket. Conditioning on the cohort is what makes the bandit contextual
// in the per-cohort categorical sense: a variant that wins for power users can
// lose for new users, and pooling those into one belief would average distinct
// regimes. The reward model is chosen per store: "bernoulli" keeps a Beta
// posterior over a reward in [0, 1], "normal" keeps a Gaussian posterior over an
// unbounded continuous metric such as latency or cost. When a half-life is
// configured, Beta evidence decays lazily toward the prior on access, so a
// variant that won last quarter does not keep its lead on history alone. The
// store is in-memory and portable: snapshot to JSON, restore on the next run.

import { BetaPosterior, type BetaPrior, UNIFORM_PRIOR } from "../beta/index.js";
import { decayFactor } from "../decay/index.js";
import { BayesDecideError } from "../errors.js";
import { NORMAL_PRIOR, type NormalInverseGammaPrior, NormalPosterior } from "../normal/index.js";
import type { ArmEvidence } from "../sequential/index.js";
import type { Cohort, Posterior, RewardModel, VariantId } from "../types.js";

// The cohort used when no context is supplied.
export const DEFAULT_COHORT = "default";

// A prior matching the store's reward model: a Beta prior for "bernoulli", a
// Normal-inverse-Gamma prior for "normal".
export type RewardPrior = BetaPrior | NormalInverseGammaPrior;

export interface PosteriorStoreConfig {
  // Reward model for every variant. Defaults to "bernoulli".
  readonly model?: RewardModel;
  // Default prior for every variant. Must match the reward model.
  readonly prior?: RewardPrior;
  // Per-variant prior overrides, so each variant can start from its own belief.
  readonly perVariantPrior?: Readonly<Record<VariantId, RewardPrior>>;
  // Half-life for time-decay, in milliseconds. When omitted, evidence never
  // decays. Time-decay applies to the Beta model only.
  readonly halfLifeMs?: number;
  // Clock used for decay timing. Defaults to Date.now.
  readonly clock?: () => number;
}

export interface StoredPosterior {
  readonly variant: VariantId;
  readonly cohort: Cohort;
  // The reward model this posterior follows.
  readonly model: RewardModel;
  // Posterior parameters: { alpha, beta } for "bernoulli", or
  // { count, runningMean, m2 } for "normal".
  readonly params: Readonly<Record<string, number>>;
  // Number of observed trials folded into this posterior.
  readonly trials: number;
  readonly updatedAt: number;
}

export interface PosteriorStoreSnapshot {
  readonly version: 1;
  readonly entries: readonly StoredPosterior[];
}

interface StoreRecord {
  readonly variant: VariantId;
  readonly cohort: Cohort;
  readonly posterior: BetaPosterior | NormalPosterior;
  trials: number;
  // Epoch ms of the last touch, or undefined if never observed yet. Undefined
  // is the sentinel rather than 0, so a clock that legitimately reads 0 (in
  // tests) is not mistaken for "never touched".
  updatedAt: number | undefined;
}

function key(variant: VariantId, cohort: Cohort): string {
  return `${variant} ${cohort}`;
}

export class PosteriorStore {
  private readonly model: RewardModel;
  private readonly prior: RewardPrior;
  private readonly perVariantPrior: Readonly<Record<VariantId, RewardPrior>>;
  private readonly halfLifeMs: number | undefined;
  private readonly clock: () => number;
  private readonly records = new Map<string, StoreRecord>();
  private readonly knownCohorts = new Set<Cohort>();

  constructor(config: PosteriorStoreConfig = {}) {
    if (config.halfLifeMs !== undefined && !(config.halfLifeMs > 0)) {
      throw new BayesDecideError("INVALID_CONFIG", "halfLifeMs must be a positive finite number.");
    }
    this.model = config.model ?? "bernoulli";
    this.prior = config.prior ?? (this.model === "normal" ? NORMAL_PRIOR : UNIFORM_PRIOR);
    this.perVariantPrior = config.perVariantPrior ?? {};
    this.halfLifeMs = config.halfLifeMs;
    this.clock = config.clock ?? (() => Date.now());
  }

  private priorFor(variant: VariantId): RewardPrior {
    return this.perVariantPrior[variant] ?? this.prior;
  }

  private makePosterior(variant: VariantId): BetaPosterior | NormalPosterior {
    const prior = this.priorFor(variant);
    return this.model === "normal"
      ? new NormalPosterior(prior as NormalInverseGammaPrior)
      : new BetaPosterior(prior as BetaPrior);
  }

  private record(variant: VariantId, cohort: Cohort): StoreRecord {
    this.knownCohorts.add(cohort);
    const k = key(variant, cohort);
    let rec = this.records.get(k);
    if (!rec) {
      rec = {
        variant,
        cohort,
        posterior: this.makePosterior(variant),
        trials: 0,
        updatedAt: undefined,
      };
      this.records.set(k, rec);
    }
    return rec;
  }

  // Apply time-decay for the time elapsed since this record was last touched,
  // then mark it touched. A no-op without a half-life, and a no-op for the
  // Normal model, which does not decay in this version.
  private decay(rec: StoreRecord, now: number): BetaPosterior | NormalPosterior {
    if (
      this.halfLifeMs !== undefined &&
      rec.updatedAt !== undefined &&
      now > rec.updatedAt &&
      rec.posterior instanceof BetaPosterior
    ) {
      rec.posterior.decayToward(decayFactor(now - rec.updatedAt, this.halfLifeMs));
    }
    rec.updatedAt = now;
    return rec.posterior;
  }

  // The posterior over the reward for one (variant, cohort).
  get(variant: VariantId, cohort: Cohort = DEFAULT_COHORT): Posterior {
    return this.decay(this.record(variant, cohort), this.clock());
  }

  // Fold one observation into the (variant, cohort) posterior. For "bernoulli"
  // the value is a reward in [0, 1]; for "normal" it is the raw continuous
  // metric.
  observe(variant: VariantId, cohort: Cohort, value: number): void {
    const rec = this.record(variant, cohort);
    const posterior = this.decay(rec, this.clock());
    if (posterior instanceof NormalPosterior) {
      posterior.observe(value);
    } else {
      posterior.observeReward(value);
    }
    rec.trials += 1;
  }

  // Number of observed trials for one (variant, cohort).
  trialsOf(variant: VariantId, cohort: Cohort = DEFAULT_COHORT): number {
    return this.records.get(key(variant, cohort))?.trials ?? 0;
  }

  // The posteriors for a set of variants within a cohort, creating prior records
  // for any variant not seen yet, so the sampler considers every arm.
  posteriorsFor(
    variants: readonly VariantId[],
    cohort: Cohort = DEFAULT_COHORT,
  ): Map<VariantId, Posterior> {
    const out = new Map<VariantId, Posterior>();
    for (const variant of variants) out.set(variant, this.get(variant, cohort));
    return out;
  }

  // The raw, data-only evidence per variant for anytime-valid testing: the
  // observed reward sum (posterior alpha above the prior) and the trial count.
  // Bernoulli only, the confidence sequence is defined on bounded [0, 1] data.
  evidenceFor(
    variants: readonly VariantId[],
    cohort: Cohort = DEFAULT_COHORT,
  ): Map<VariantId, ArmEvidence> {
    if (this.model !== "bernoulli") {
      throw new BayesDecideError(
        "INVALID_CONFIG",
        "anytime-valid evidence requires the bernoulli reward model.",
      );
    }
    const out = new Map<VariantId, ArmEvidence>();
    for (const variant of variants) {
      const rec = this.records.get(key(variant, cohort));
      if (!rec || !(rec.posterior instanceof BetaPosterior)) {
        out.set(variant, { successes: 0, trials: 0 });
        continue;
      }
      const priorAlpha = (this.priorFor(variant) as BetaPrior).alpha;
      const successes = Math.max(0, rec.posterior.snapshot().alpha - priorAlpha);
      out.set(variant, { successes, trials: rec.trials });
    }
    return out;
  }

  // Total trials across a set of variants within a cohort.
  totalTrials(variants: readonly VariantId[], cohort: Cohort = DEFAULT_COHORT): number {
    let total = 0;
    for (const variant of variants) total += this.trialsOf(variant, cohort);
    return total;
  }

  cohorts(): Cohort[] {
    return [...this.knownCohorts];
  }

  private paramsOf(posterior: BetaPosterior | NormalPosterior): Record<string, number> {
    if (posterior instanceof NormalPosterior) {
      const snap = posterior.snapshot();
      return { count: snap.count, runningMean: snap.runningMean, m2: snap.m2 };
    }
    const snap = posterior.snapshot();
    return { alpha: snap.alpha, beta: snap.beta };
  }

  snapshot(): PosteriorStoreSnapshot {
    const entries: StoredPosterior[] = [];
    for (const rec of this.records.values()) {
      entries.push({
        variant: rec.variant,
        cohort: rec.cohort,
        model: this.model,
        params: this.paramsOf(rec.posterior),
        trials: rec.trials,
        updatedAt: rec.updatedAt ?? 0,
      });
    }
    return { version: 1, entries };
  }

  private restore(
    model: RewardModel,
    variant: VariantId,
    params: Readonly<Record<string, number>>,
  ): BetaPosterior | NormalPosterior {
    if (model === "normal") {
      return NormalPosterior.fromSnapshot(
        {
          count: params["count"] ?? 0,
          runningMean: params["runningMean"] ?? 0,
          m2: params["m2"] ?? 0,
        },
        this.priorFor(variant) as NormalInverseGammaPrior,
      );
    }
    return BetaPosterior.fromSnapshot(
      { alpha: params["alpha"] ?? 0, beta: params["beta"] ?? 0 },
      this.priorFor(variant) as BetaPrior,
    );
  }

  load(snapshot: PosteriorStoreSnapshot): void {
    if (snapshot.version !== 1 || !Array.isArray(snapshot.entries)) {
      throw new BayesDecideError("INVALID_SNAPSHOT", "unsupported posterior store snapshot.");
    }
    this.records.clear();
    this.knownCohorts.clear();
    for (const e of snapshot.entries) {
      if (
        typeof e.variant !== "string" ||
        typeof e.cohort !== "string" ||
        (e.model !== "bernoulli" && e.model !== "normal") ||
        e.model !== this.model ||
        typeof e.params !== "object" ||
        e.params === null ||
        !Number.isInteger(e.trials) ||
        e.trials < 0
      ) {
        throw new BayesDecideError("INVALID_SNAPSHOT", "malformed posterior store entry.");
      }
      this.records.set(key(e.variant, e.cohort), {
        variant: e.variant,
        cohort: e.cohort,
        posterior: this.restore(e.model, e.variant, e.params),
        trials: e.trials,
        updatedAt: e.updatedAt,
      });
      this.knownCohorts.add(e.cohort);
    }
  }

  reset(): void {
    this.records.clear();
    this.knownCohorts.clear();
  }
}
