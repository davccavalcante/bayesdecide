// The variant registry, component one of the bandit. Every prompt variant under
// test is registered with a stable id, an optional human label (a version tag,
// a description), an optional per-variant prior, and free-form metadata. The
// registry is the source of truth for which arms exist, so the sampler always
// considers every registered variant, including ones that have not been tried
// yet, which still get explored from their prior.

import type { BetaPrior } from "../beta/index.js";
import { BayesDecideError } from "../errors.js";
import type { VariantId } from "../types.js";

export interface VariantConfig {
  // Stable, unique identifier for the variant.
  readonly id: VariantId;
  // Optional human-readable label, for example a version tag.
  readonly label?: string;
  // Optional per-variant Beta prior; falls back to the experiment default.
  readonly prior?: BetaPrior;
  // Optional free-form metadata carried with the variant.
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface RegisteredVariant {
  readonly id: VariantId;
  readonly label: string | undefined;
  readonly prior: BetaPrior | undefined;
  readonly metadata: Readonly<Record<string, unknown>> | undefined;
}

export class VariantRegistry {
  private readonly variants = new Map<VariantId, RegisteredVariant>();

  // Register a variant. Ids must be non-empty and unique.
  add(config: VariantConfig): RegisteredVariant {
    if (typeof config.id !== "string" || config.id.length === 0) {
      throw new BayesDecideError("INVALID_VARIANT", "variant id must be a non-empty string.");
    }
    if (this.variants.has(config.id)) {
      throw new BayesDecideError(
        "INVALID_VARIANT",
        `variant "${config.id}" is already registered.`,
      );
    }
    const variant: RegisteredVariant = {
      id: config.id,
      label: config.label,
      prior: config.prior,
      metadata: config.metadata,
    };
    this.variants.set(config.id, variant);
    return variant;
  }

  has(id: VariantId): boolean {
    return this.variants.has(id);
  }

  get(id: VariantId): RegisteredVariant {
    const variant = this.variants.get(id);
    if (!variant) {
      throw new BayesDecideError("INVALID_VARIANT", `variant "${id}" is not registered.`);
    }
    return variant;
  }

  ids(): VariantId[] {
    return [...this.variants.keys()];
  }

  list(): RegisteredVariant[] {
    return [...this.variants.values()];
  }

  remove(id: VariantId): void {
    this.variants.delete(id);
  }

  size(): number {
    return this.variants.size;
  }
}
