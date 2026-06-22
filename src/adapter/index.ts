// The framework-agnostic adapter, the integration seam. It is dependency
// injected on purpose: it takes a generate function instead of importing any
// model SDK, so it binds an experiment to the Vercel AI SDK, Mastra, Genkit, a
// raw fetch, or a non-human entity's own generation loop without a single hard
// dependency, which keeps the core node-free and zero-dependency. A prompt
// router holds a map of variant ids to prompts; it asks the experiment which
// variant to serve, runs it, scores the output, and folds the reward back in.
// This is the loop a non-human entity (NHE) closes over the prompt variants it
// generates: a complement to systems that mutate prompts, this one decides among
// them under uncertainty.

import { BayesDecideError } from "../errors.js";
import type { Experiment } from "../index.js";
import { DEFAULT_COHORT } from "../store/index.js";
import type { Cohort, Reward, VariantId } from "../types.js";

export interface PromptRouterConfig<P> {
  // The experiment that owns the posteriors and the stopping rule.
  readonly experiment: Experiment;
  // The prompt payload for each variant id. Any id not yet registered on the
  // experiment is registered automatically.
  readonly prompts: Readonly<Record<VariantId, P>>;
}

export interface RoutedPrompt<P> {
  readonly variant: VariantId;
  readonly prompt: P;
  readonly cohort: Cohort;
}

export interface PromptRunResult<P, T> extends RoutedPrompt<P> {
  readonly output: T;
  readonly reward: Reward;
}

export interface PromptRouter<P> {
  // Pick a variant for this query and return its prompt payload.
  route(cohort?: Cohort): RoutedPrompt<P>;
  // Fold an observed reward back into the chosen variant's belief.
  record(variant: VariantId, reward: Reward, cohort?: Cohort): void;
  // The full loop: route, run the injected generator, score, and observe.
  run<T>(
    generate: (prompt: P, variant: VariantId) => Promise<T> | T,
    score: (output: T, routed: RoutedPrompt<P>) => Reward | Promise<Reward>,
    cohort?: Cohort,
  ): Promise<PromptRunResult<P, T>>;
}

// Bind an experiment to a map of prompt variants and return a router that any
// generation backend can drive.
export function createPromptRouter<P>(config: PromptRouterConfig<P>): PromptRouter<P> {
  const { experiment, prompts } = config;
  const ids = Object.keys(prompts);
  if (ids.length === 0) {
    throw new BayesDecideError(
      "INVALID_CONFIG",
      "prompt router needs at least one prompt variant.",
    );
  }
  const known = new Set(experiment.variants().map((variant) => variant.id));
  for (const id of ids) {
    if (!known.has(id)) experiment.addVariant({ id });
  }

  const router: PromptRouter<P> = {
    route(cohort = DEFAULT_COHORT): RoutedPrompt<P> {
      const { variant } = experiment.select(cohort);
      const prompt = prompts[variant];
      if (prompt === undefined) {
        throw new BayesDecideError(
          "INVALID_VARIANT",
          `no prompt registered for variant "${variant}".`,
        );
      }
      return { variant, prompt, cohort };
    },
    record(variant: VariantId, reward: Reward, cohort = DEFAULT_COHORT): void {
      experiment.observe(variant, reward, cohort);
    },
    async run<T>(
      generate: (prompt: P, variant: VariantId) => Promise<T> | T,
      score: (output: T, routed: RoutedPrompt<P>) => Reward | Promise<Reward>,
      cohort = DEFAULT_COHORT,
    ): Promise<PromptRunResult<P, T>> {
      const routed = router.route(cohort);
      const output = await generate(routed.prompt, routed.variant);
      const reward = await score(output, routed);
      experiment.observe(routed.variant, reward, cohort);
      return { ...routed, output, reward };
    },
  };
  return router;
}
