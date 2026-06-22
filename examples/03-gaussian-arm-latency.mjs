// The Gaussian arm for an unbounded continuous metric. A Beta arm models a
// reward in [0, 1]; latency, cost, and token counts live outside that range, so
// this uses the "normal" reward model. Reward is a utility to maximize, so we
// feed negative latency in milliseconds: the bandit then prefers the lower
// latency variant. Run it with: node examples/03-gaussian-arm-latency.mjs

import { createExperiment } from "../dist/index.js";

const experiment = createExperiment({
  seed: 4,
  rewardModel: "normal",
  variants: [{ id: "small-model" }, { id: "large-model" }],
});

// True latency profiles in milliseconds, with Gaussian noise.
const rng = gaussian(11);
function latencyMs(variant) {
  return variant === "small-model" ? 180 + rng() * 40 : 520 + rng() * 90;
}

for (let query = 0; query < 400; query += 1) {
  const { variant } = experiment.select();
  // Maximize utility, so reward is negative latency: faster is better.
  experiment.observe(variant, -latencyMs(variant));
}

for (const report of experiment.report()) {
  console.log(
    `${report.variant.padEnd(12)} mean latency=${(-report.mean).toFixed(1)}ms ` +
      `interval=[${report.credibleInterval.map((v) => (-v).toFixed(1)).reverse().join(", ")}]ms ` +
      `P(best)=${report.probabilityBest.toFixed(3)}`,
  );
}
console.log("chosen:", experiment.best());

function gaussian(seed) {
  let a = seed >>> 0;
  const uniform = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    const u = Math.max(uniform(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * uniform());
  };
}
