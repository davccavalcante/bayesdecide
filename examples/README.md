# BayesDecide examples

Runnable demonstrations of `@takk/bayesdecide`. Each script runs the real bandit
from the compiled package, so build first, then run any example with Node.

```bash
pnpm run build
node examples/01-prompt-ab-test.mjs
```

Every number these scripts print comes from real execution, never from a
closed-form estimate.

| Example | What it shows |
|---------|---------------|
| [01-prompt-ab-test.mjs](01-prompt-ab-test.mjs) | Thompson sampling across three prompt variants, traffic allocation, the per-variant report, and the sequential stopping decision. |
| [02-llm-judge-rewards.mjs](02-llm-judge-rewards.mjs) | Continuous rewards in [0, 1] from an LLM-as-judge rubric, folded in as fractional evidence. |
| [03-gaussian-arm-latency.mjs](03-gaussian-arm-latency.mjs) | The Gaussian arm (`rewardModel: "normal"`) for an unbounded metric, here choosing the lower-latency model. |
| [04-anytime-valid-stopping.mjs](04-anytime-valid-stopping.mjs) | Anytime-valid stopping, peeking after every observation and stopping the instant the leader's confidence sequence separates. |
| [05-agent-loop-nhe.mjs](05-agent-loop-nhe.mjs) | The non-human entity (NHE) loop: the prompt-router adapter binds an experiment to any generation backend by dependency injection. |
| [06-cohorts-contextual.mjs](06-cohorts-contextual.mjs) | Per-cohort categorical context, where the winning variant differs by audience. |

For a regret comparison against a uniform A/B test across several scenarios, run
the benchmark:

```bash
node benchmarks/decide-benchmark.mjs
```
