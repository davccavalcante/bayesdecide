// Prompt A/B/n test with Thompson sampling. Three prompt variants compete; the
// bandit routes more traffic to whichever looks best while staying calibrated,
// and the sequential rule promotes a winner once the evidence is decisive. Run
// it with: node examples/01-prompt-ab-test.mjs

import { createExperiment } from "../dist/index.js";

// Unknown-to-the-bandit true success rates for three prompt variants.
const truth = { terse: 0.42, friendly: 0.55, expert: 0.68 };
const rng = mulberry(7);

const experiment = createExperiment({
  seed: 1,
  variants: Object.keys(truth).map((id) => ({ id })),
  confidence: 0.95,
  minTrials: 60,
});

const pulls = { terse: 0, friendly: 0, expert: 0 };
for (let query = 0; query < 1500; query += 1) {
  const { variant } = experiment.select();
  pulls[variant] += 1;
  // Serve the variant, observe whether the user was satisfied (1) or not (0).
  experiment.observe(variant, rng() < truth[variant] ? 1 : 0);
}

console.log("traffic share:", fractions(pulls, 1500));
console.log("report:", experiment.report().map(summary));
console.log("decision:", experiment.decide());

function summary(report) {
  return {
    variant: report.variant,
    mean: round(report.mean),
    interval: report.credibleInterval.map(round),
    trials: report.trials,
    probabilityBest: round(report.probabilityBest),
  };
}

function fractions(counts, total) {
  return Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, round(v / total)]));
}

function round(value) {
  return Number(value.toFixed(3));
}

// A tiny deterministic generator so the demo reproduces exactly.
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
