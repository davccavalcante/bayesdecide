# @takk/bayesdecide - Technical Specification

**Version:** 1.0.0
**Status:** Stable
**License:** Apache-2.0

This document is the binding contract between `@takk/bayesdecide` and its consumers. Behavior described here is covered by SemVer: breaking changes require a major version bump and a deprecation cycle (see [SEMVER POLICY](#52-semver-policy)).

---

## 1. Purpose

BayesDecide is a universal, zero-runtime-dependency library and CLI that decides, per request, which variant of a choice (a prompt, a model, a route, a layout) to serve, and when there is enough evidence to call a winner, instead of splitting traffic evenly and waiting for a fixed-horizon A/B test to conclude. It does this by, transparently:

- **Modeling** the reward of each variant as a conjugate posterior, a Beta posterior for bounded rewards in [0, 1] and a Normal-inverse-Gamma posterior for unbounded metrics, conditioned on an optional per-cohort context.
- **Updating** that posterior in closed form on each observed reward, with O(1) updates and zero inference latency.
- **Selecting** the variant to serve by Thompson sampling, drawing each posterior and serving the argmax, so a promising variant is explored while a clear winner is exploited, instead of a fixed even split.
- **Measuring** the probability that each variant is best by Monte Carlo over the posteriors, and reporting a credible decision at any time.
- **Stopping** with a Bayesian sequential heuristic by default, or with an anytime-valid e-process that controls error under unlimited peeking.
- **Proving** the decision trail with a tamper-evident hash-chained audit log.

It is library-shaped, not service-shaped. There is no central server, no SaaS dependency, no SDK lock-in. The core is node-free; it runs in Node, edge runtimes, and the browser. It is a decision engine for Massive Intelligence (IM) systems and for any experiment where a choice is served repeatedly and rewarded.

---

## 2. Public surface

### 2.1 Entry points

The package ships sixteen functional subpath exports plus `./package.json`, each with separate `import` (ESM) and `require` (CJS) conditions and matching `.d.ts` / `.d.cts` files:

| Subpath | Use |
|---|---|
| `.` | Facade `createExperiment` / `Experiment`, plus the full toolkit and types |
| `./beta` | `BetaPosterior` and the bundled priors `UNIFORM_PRIOR`, `JEFFREYS_PRIOR`, `OPTIMISTIC_PRIOR`; `observeReward` folds fractional evidence in [0, 1] |
| `./normal` | `NormalPosterior` and `NORMAL_PRIOR`, a Normal-inverse-Gamma conjugate with Gaussian Thompson draws and an exact Student-t credible interval |
| `./adapter` | `createPromptRouter`, a framework-agnostic, dependency-injected router with `route` / `record` / `run` |
| `./calculator` | `estimateAcceleration`, the expected speed-up of a real bandit over a uniform A/B test |
| `./registry` | `VariantRegistry`, the ordered set of variants |
| `./store` | `PosteriorStore`, one posterior per (variant, cohort), model-aware, snapshot/load |
| `./sampler` | `ThompsonSampler`, `"thompson"` or `"greedy"` selection over the posteriors |
| `./bestarm` | `probabilityBest` by Monte Carlo and `leadingArm` |
| `./promotion` | `decideStop`, the Bayesian sequential stopping heuristic |
| `./sequential` | `confidenceSequence` and `decideStopAnytimeValid`, a Beta-Binomial mixture e-process valid under unlimited peeking |
| `./evaluator` | `binary`, `clampReward`, `fromThreshold`, `normalize`, and the `Scorer` type for mapping outcomes to rewards |
| `./decay` | `decayFactor`, exponential time-decay of evidence |
| `./audit` | `AuditLog`, an append-only SHA-256 hash chain over the Web Crypto API |
| `./node` | `createFileStore`, durable file-backed persistence (the only Node-only entry) |
| `./edge` | The node-free core plus `./audit`, re-exported for edge runtimes |
| `./package.json` | Manifest access for tooling |

A `bayesdecide` binary is exposed via `package.json#bin -> ./dist/cli/index.js`.

### 2.2 Core API

#### `createExperiment(config?: ExperimentConfig): Experiment`

Returns a fully wired experiment binding the variant registry, the posterior store, the Thompson sampler, the best-arm estimator, the stopping rule, the optional reward scorer, optional time-decay, and a seeded generator.

```ts
interface ExperimentConfig {
  variants?: readonly string[];                       // initial variant ids; more can be added later
  rewardModel?: "bernoulli" | "normal";               // default "bernoulli"
  prior?: BetaPrior | NormalPrior;                    // default UNIFORM_PRIOR for bernoulli, NORMAL_PRIOR for normal
  perVariantPrior?: Readonly<Record<string, BetaPrior | NormalPrior>>;
  strategy?: "thompson" | "greedy";                   // default "thompson"
  stopping?: "bayesian" | "anytime-valid";            // default "bayesian"
  confidence?: number;                                // default 0.95
  alpha?: number;                                     // default 1 - confidence
  minTrials?: number;                                 // do not call a winner before this many observations
  maxTrials?: number;                                 // safety bound on total observations
  bestArmDraws?: number;                              // Monte Carlo draws for probabilityBest, default 2000
  decay?: DecayConfig | false;                        // disabled by default
  seed?: number;                                      // omit for a non-deterministic experiment
  clock?: () => number;                               // default Date.now
  observer?: ExperimentObserver;                      // telemetry and governance hook; errors never break the experiment
}
```

```ts
interface ExperimentObserver {
  onSelect?(variant: string, cohort: string | undefined): void;
  onObserve?(variant: string, reward: number, cohort: string | undefined): void;
  onDecision?(report: DecisionReport): void;
}
```

```ts
interface Experiment {
  addVariant(id: string): void;
  variants(): readonly string[];
  select(cohort?: string): string;
  observe(variant: string, reward: number, cohort?: string): void;
  pull<T>(run: (variant: string) => Promise<T>, score: Scorer<T>, cohort?: string): Promise<T>;
  probabilityBest(cohort?: string): Readonly<Record<string, number>>;
  best(cohort?: string): string;
  report(cohort?: string, level?: number): DecisionReport;
  decide(cohort?: string): DecisionReport;
  promote(cohort?: string): string;
  snapshot(): ExperimentSnapshot;
  load(snapshot: ExperimentSnapshot): void;
  reset(): void;
}
```

- `select` draws the next variant to serve under the configured strategy.
- `observe` folds an observed reward into the posterior for `(variant, cohort)`.
- `pull` is the convenience loop: it selects a variant, runs your function, scores the result into a reward, and observes it.
- `probabilityBest` returns the Monte Carlo probability that each variant is the best.
- `best` returns the leading variant by posterior; `decide` is `report` evaluated against the stopping rule.
- `promote` is advisory: it returns the recommended winner. It never mutates the experiment, never changes the strategy, and never routes traffic.

### 2.3 Decision report

```ts
interface DecisionReport {
  readonly cohort?: string;             // the cohort this report describes
  readonly best: string;                // leading variant id
  readonly probabilityBest: Readonly<Record<string, number>>;
  readonly trials: number;              // total observations in this cohort
  readonly stop: boolean;               // has the stopping rule fired
  readonly confidence: number;          // target confidence the rule was evaluated at
  readonly reason: DecisionReason;
}

type DecisionReason =
  | "winner"                            // a variant cleared the stopping criterion
  | "insufficient-evidence"             // not enough trials or no clear leader yet
  | "min-trials"                        // below the minTrials floor
  | "max-trials";                       // the maxTrials bound was reached
```

The optional `level` argument to `report` selects the credible level for the interval reporting, defaulting to `confidence`.

### 2.4 Error model

A single error type carries a stable, machine-readable code. Callers branch on `error.code`, never on message text.

```
Error
 └─ BayesDecideError  { code: BayesDecideErrorCode }
```

| Code | Raised when |
|---|---|
| `INVALID_CONFIG` | A malformed option (out-of-range confidence, non-integer minTrials, unknown reward model) |
| `INVALID_PRIOR` | A Beta or Normal-inverse-Gamma prior parameter is not finite and in range |
| `INVALID_REWARD` | A Bernoulli reward outside [0, 1], or a non-finite Normal reward |
| `UNKNOWN_VARIANT` | An operation referenced a variant id not in the registry |
| `INVALID_STATE` | An operation invalid for the current experiment state |
| `INVALID_SNAPSHOT` | A malformed or unsupported experiment snapshot |
| `NUMERIC` | A special-function domain error |

### 2.5 Audit events

Each entry has `index`, `previousHash`, `hash`, and a `DecisionEvent { variant, reward?, cohort?, probabilityBest?, stop?, reason?, at }`. `append` chains a SHA-256 hash over the canonicalized event; `seal()` returns the current head hash; `verify()` recomputes the chain and returns a boolean. The seal is an integrity seal, not a digital signature: it proves a log was not altered after sealing, not who produced it. The log is tamper-evident, meaning alteration is detectable, not unalterable.

---

## 3. Architecture

```
+-------------------------------------------------+
| Caller code                                     |
| const exp = createExperiment({...})             |
| const v = exp.select('mobile')                  |
| exp.observe(v, reward, 'mobile')                 |
+-----------------------+-------------------------+
                        | reward of each served variant
                        v
+-------------------------------------------------+
| Facade                                          |
| - Variant registry (registry)                   |
| - Posterior store per (variant, cohort) (store)  |
| - Conjugate update (beta / normal), with decay   |
| - Thompson selection (sampler)                   |
| - Best-arm probability (bestarm, Monte Carlo)    |
| - Stopping rule (promotion / sequential)         |
| - Reward scoring (evaluator)                      |
| - Audit trail (audit)                            |
+-----------------------+-------------------------+
                        | selected variant / DecisionReport
                        v
                  Caller continues
```

### 3.1 Inference

Each `(variant, cohort)` holds a posterior over its reward. For the Bernoulli reward model, that is a `BetaPosterior`; an observed reward `r` in [0, 1] updates it to `Beta(alpha + r, beta + (1 - r))`, so a fractional reward folds in fractional evidence. The success probability used for selection is a single posterior draw (`thompson` strategy) or the posterior mean (`greedy` strategy). The credible interval is the exact Beta quantile, computed from `lgamma` (Lanczos), the regularized incomplete beta (Lentz continued fraction), and its inverse (bisection). `UNIFORM_PRIOR` Beta(1, 1), `JEFFREYS_PRIOR` Beta(0.5, 0.5), and `OPTIMISTIC_PRIOR` Beta(8, 2) ship; any prior is accepted globally and per variant.

For the Normal reward model, each variant holds a `NormalPosterior`, a Normal-inverse-Gamma conjugate over an unknown mean and variance. It is updated online with Welford's algorithm so the running mean and sum of squared deviations stay numerically stable. A Thompson draw samples the variance from the inverse-Gamma then the mean from the conditional Normal; the credible interval is the exact Student-t interval. Use the Normal arm for unbounded metrics (latency, revenue, token cost); the Beta arm is for rewards bounded in [0, 1].

### 3.2 Posterior store, keyed by cohort

`PosteriorStore` keeps one posterior per `(variant, cohort)`. The cohort is a per-cohort categorical context: the discrete form of a contextual bandit, where each cohort label gets its own independent set of posteriors. This separates regimes that should not be pooled, a layout that wins on mobile may lose on desktop, so `cohort: "mobile"` and `cohort: "desktop"` learn separately. When no cohort is given, a default cohort is used. Feature-based contextual models, where a continuous feature vector conditions the posterior, are on the roadmap and are not in 1.0.0. The store is model-aware (Beta or Normal) and a snapshot is portable JSON, validated on load.

### 3.3 Selection

`ThompsonSampler` implements two strategies. Under `"thompson"` (default), it draws one sample from each variant's posterior and serves the argmax, so exploration is proportional to the posterior probability that a variant is best, the belief keeps learning, and a promising variant is not starved. Under `"greedy"`, it serves the variant with the highest posterior mean, pure exploitation with no exploration. Thompson sampling is seeded and reproducible when `seed` is set.

### 3.4 Best-arm probability

`probabilityBest` estimates, for each variant, the probability that it has the highest reward, by Monte Carlo: it draws `bestArmDraws` (default 2000) joint samples from all posteriors and counts how often each variant is the argmax. `leadingArm` returns the current argmax of those probabilities. This is the quantity the Bayesian stopping rule reads.

### 3.5 Stopping: Bayesian heuristic (default)

`decideStop` implements the default stopping rule. It fires `stop: true` with reason `winner` when the best-arm probability of the leader clears `confidence` (default 0.95), provided at least `minTrials` observations have been seen, and it forces a stop at `maxTrials`. This is a sound DECISION HEURISTIC: it answers "which variant should I serve now" well, but it is NOT an error-controlled test under repeated peeking. Evaluating it after every observation inflates the rate of false winner calls beyond `1 - confidence`. When you peek continuously and need a calibrated error guarantee, use the anytime-valid mode below.

### 3.6 Stopping: anytime-valid (opt-in, bernoulli only)

`confidenceSequence` and `decideStopAnytimeValid` implement an error-controlled counterpart, a Beta-Binomial mixture e-process. It produces a confidence sequence, a sequence of intervals that jointly cover the true reward with probability at least `confidence` for ALL sample sizes at once, by Ville's inequality. `decideStopAnytimeValid` stops when the leader's confidence-sequence lower bound exceeds every other variant's upper bound. Because the guarantee holds simultaneously for all sample sizes, the decision is valid under unlimited peeking: you may evaluate it after every single observation and the false-winner rate stays bounded by `1 - confidence`. This mode is bernoulli only in 1.0.0. Select it with `stopping: "anytime-valid"`.

### 3.7 Reward scoring

The `./evaluator` module maps raw outcomes to rewards. `binary` maps a boolean outcome to 0 or 1. `clampReward` clamps a value into [0, 1] for the Beta arm. `fromThreshold` turns a metric and a threshold into a binary reward. `normalize` linearly maps a value from a known range into [0, 1]. A `Scorer<T>` is the function type `(result: T) => number` used by `pull` to turn a run result into a reward. For unbounded metrics, score into the Normal arm rather than clamping.

### 3.8 Time-decay

When `decay: { halfLifeMs }` is set, evidence above the prior is scaled back toward the prior by `0.5 ** (elapsed / halfLifeMs)` on read, the escape hatch for slow non-stationarity, for example a variant whose reward drifts as the population changes. The posterior never decays below the prior, so it stays a valid distribution. Off by default.

### 3.9 Promotion engine

`promote` and the `./promotion` module are ADVISORY. `promote` returns the recommended winner for a cohort, the variant the stopping rule would call, but it never mutates experiment state, never switches the strategy to greedy, and never routes traffic. Acting on the recommendation, freezing the experiment, redirecting users, recording a rollout, is the caller's responsibility. This keeps the decision and the action separate and auditable.

### 3.10 Audit trail

`AuditLog` records selections and decisions append-only. `append` chains a SHA-256 hash over the canonicalized event via the Web Crypto API; `verify` recomputes and compares; `seal` returns the head hash; `list` returns the entries. Canonical JSON serialization (key-sorted) makes the chain reproducible across runtimes. The log is tamper-evident: any alteration of a past entry breaks the chain and is detected by `verify`. It is not unalterable storage.

### 3.11 Observability and governance

An optional `ExperimentObserver` is notified of every selection (`onSelect`), every observed reward (`onObserve`), and every decision (`onDecision`). It is the seam for telemetry and governance: emit an OpenTelemetry span or metric per selection, ship the decision to a compliance log, or aggregate experiment state across processes in a shared store of your own. The callbacks run on the experiment's hot path; an observer error is swallowed so telemetry can never break a selection. No runtime dependency is taken.

### 3.12 Adapter

`./adapter` exposes `createPromptRouter`, a framework-agnostic, dependency-injected router around an experiment. It exposes `route` (pick a variant for an incoming request and its cohort), `record` (fold an observed reward back), and `run` (route, invoke the injected handler, score, and record in one call). It takes no framework dependency; the handler, the scorer, and the cohort resolver are all injected by the caller, so it binds to any Massive Intelligence (IM) stack or HTTP layer.

---

## 4. Operational SLOs

The library is small; targets here are runtime characteristics, not service SLOs.

| Target | Budget |
|---|---|
| Runtime dependencies (required) | 0 |
| ESM core bundle (`dist/index.js`) | <= 6 KB brotli |
| Per-observation update | O(1), closed form |
| Per-selection | one posterior draw per variant for `thompson`; argmax of means for `greedy` |
| Per best-arm estimate | O(variants * bestArmDraws), Monte Carlo |
| Engines | Node >= 20.0.0 |
| Node-free core | the audit seal uses Web Crypto, not node:crypto |

Bundle budgets are enforced by `size-limit` in CI.

---

## 5. Stability promise

### 5.1 What counts as the public API

For 1.0.0 onward:

- Every name exported from the root and from each subpath export.
- Every type, interface, class shape, function signature, and discriminated-union variant reachable from those exports.
- The shape of `ExperimentConfig`, `Experiment`, `DecisionReport`, `ExperimentObserver`, `ExperimentSnapshot`, and every audit type.
- The CLI flags and subcommands of `bayesdecide` and its exit codes.
- The JSON schema of an experiment snapshot and of an audit log.

Not part of the public API:

- Anything inside `src/` that is not re-exported from a public entry point.
- The internal numerics constants of the special functions.
- The format of any debug output.

### 5.2 SemVer policy

| Change | Bump |
|---|---|
| Bug fix, internal refactor, doc-only | patch (`1.0.0 -> 1.0.1`) |
| New export, new optional field, new entry point | minor (`1.0.0 -> 1.1.0`) |
| Renaming/removing an export, signature change, snapshot schema change, CLI flag removal | major (`1.0.0 -> 2.0.0`) |

### 5.3 Deprecation policy

Breaking a public API requires:

1. **Announce** the deprecation in a minor release of the current major: add `@deprecated` JSDoc on the export.
2. **Ship** the deprecated API for at least one further minor of the same major. Consumers must always have a non-deprecated path.
3. **Remove** only in the next major release, accompanied by a `MIGRATING.md` with a migration recipe.

Security-driven exceptions ship in the next patch across all supported majors with a `### Security` CHANGELOG entry.

### 5.4 License and provenance invariants

- License stays Apache-2.0 within a major.
- `NOTICE` is preserved verbatim in the tarball.
- Every release is published with `--provenance` (SLSA attestation by GitHub Actions). Consumers can verify via `npm view @takk/bayesdecide@<version> --json | jq .dist.attestations`.

---

## 6. CLI

The `bayesdecide` binary exposes two subcommands.

### 6.1 `simulate`

Runs a synthetic experiment and compares Thompson sampling against a uniform A/B split, printing the `regretReduction`, the fraction of regret the bandit avoids relative to the even split.

| Flag | Meaning |
|---|---|
| `--n` | Number of trials to simulate |
| `--variants` | Number of variants, or a comma-separated list of true reward rates |
| `--confidence` | Target confidence for the stopping rule (default 0.95) |
| `--seed` | Seed for a reproducible run |

### 6.2 `replay`

Folds a stream of observations into an experiment and reports the decision. It reads whitespace-separated `variant reward` pairs from a file argument or from stdin, one observation per pair, then prints the best-arm probabilities and the stopping decision.

### 6.3 Exit codes

| Code | Meaning |
|---|---|
| `0` | Success |
| `64` | Usage error (bad flags or arguments) |
| `65` | Data error (malformed observation in the replay stream) |
| `66` | No input (replay invoked with no file and no stdin) |

---

## 7. Runtime expectations

- BayesDecide is a library; it does not call out to any service at import time and makes no outbound network calls of its own. The adapter calls only the handler you inject into it.
- Every selection and decision is synchronous and deterministic for a given seed and posterior. The only asynchronous surfaces are `pull`, the adapter's `run`, and the audit seal and verify, which await the Web Crypto digest.
- Time-decay is configurable; with decay off and the default Bayesian stopping rule, the decision is pure conjugate Bayesian inference over the posteriors.
- Thompson sampling and the Monte Carlo best-arm estimate are seeded and reproducible when `seed` is set.
- Logarithmic regret is a theoretical property of Thompson sampling, not a guarantee this package enforces; observed regret depends on the rewards, the priors, and the cohort structure.

---

## 8. Test surface

- Unit tests for every module: the special functions, the seeded RNG, the Beta posterior, the Normal-inverse-Gamma posterior, the registry, the store, the Thompson sampler, the best-arm estimator, the Bayesian stopping rule, the anytime-valid confidence sequence, the evaluator, decay, the facade experiment, the adapter, the calculator, cohort conditioning, the audit chain, the file store, the edge barrel, the errors, and the CLI.
- A distribution smoke test that exercises the compiled ESM and CJS artifacts and spawns the compiled CLI as a single Node process.
- A paired-simulation benchmark and runnable examples that import the compiled `dist` and produce every number from real execution.

Coverage thresholds enforced via `vitest.config.ts`: `lines >= 80`, `functions >= 80`, `statements >= 80`, `branches >= 80`.

---

## 9. Non-goals (in 1.0)

- Feature-based contextual bandits (the 1.0 context is a per-cohort categorical context; feature-vector conditioning is planned for a later release).
- An anytime-valid stopping rule for the Normal reward model (the 1.0 anytime-valid mode is bernoulli only; the Bayesian heuristic covers both models).
- Persistence backends for Redis, SQLite, or Postgres (implement the `PosteriorStore` interface; reference adapters planned for a later release).
- Signed and timestamped audit seals (the current seal is integrity-only).
- A hosted experiment dashboard and a federated decision network (separate products).

---

**Owner:** David C Cavalcante, davcavalcante@proton.me, Takk Innovate Studio, https://takk.ag
**Repository:** github.com/davccavalcante/bayesdecide
