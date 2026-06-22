// Continuous rewards from an LLM-as-judge. The reward does not have to be 0 or
// 1: a rubric score in [0, 1] folds in as fractional evidence, so a judge that
// rates an answer 0.8 moves the posterior four times as much toward success as
// toward failure. Run it with: node examples/02-llm-judge-rewards.mjs

import { createExperiment } from "../dist/index.js";

const experiment = createExperiment({
  seed: 1,
  variants: [{ id: "chain-of-thought" }, { id: "direct" }],
  strategy: "thompson",
});

// Stand in for a real judge: chain-of-thought scores higher on average, with
// noise, both on a continuous [0, 1] rubric.
const rng = mulberry(3);
function judge(variant) {
  const base = variant === "chain-of-thought" ? 0.78 : 0.61;
  return clamp(base + (rng() - 0.5) * 0.3);
}

for (let query = 0; query < 600; query += 1) {
  const { variant } = experiment.select();
  experiment.observe(variant, judge(variant));
}

for (const report of experiment.report()) {
  console.log(
    `${report.variant.padEnd(18)} mean=${report.mean.toFixed(3)} ` +
      `interval=[${report.credibleInterval.map((v) => v.toFixed(3)).join(", ")}] ` +
      `P(best)=${report.probabilityBest.toFixed(3)}`,
  );
}

function clamp(value) {
  return Math.min(1, Math.max(0, value));
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
