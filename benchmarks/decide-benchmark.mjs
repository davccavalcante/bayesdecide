// Real regret benchmark: the Thompson bandit versus a uniform equal-split A/B
// test, across a range of scenarios. Every number is the product of running the
// actual bandit from the compiled package against known true reward rates, never
// a closed-form estimate. Run it with: node benchmarks/decide-benchmark.mjs

import { estimateAcceleration } from "../dist/calculator/index.js";

const scenarios = [
  { name: "2 variants, small gap", trueRates: [0.5, 0.55] },
  { name: "2 variants, large gap", trueRates: [0.3, 0.7] },
  { name: "4 variants, graded", trueRates: [0.4, 0.5, 0.6, 0.7] },
  { name: "6 variants, one star", trueRates: [0.3, 0.32, 0.34, 0.36, 0.38, 0.62] },
  { name: "8 variants, flat field", trueRates: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.58] },
];

const queries = 4000;
const header = [
  "scenario".padEnd(26),
  "bandit regret".padStart(14),
  "uniform regret".padStart(15),
  "regret cut".padStart(11),
  "best share".padStart(11),
  "winner".padStart(11),
];
console.log(header.join(" "));
console.log("-".repeat(header.join(" ").length));

for (const scenario of scenarios) {
  const result = estimateAcceleration({ trueRates: scenario.trueRates, queries, seed: 1 });
  const row = [
    scenario.name.padEnd(26),
    result.adaptive.regret.toFixed(1).padStart(14),
    result.uniform.regret.toFixed(1).padStart(15),
    `${(result.regretReduction * 100).toFixed(1)}%`.padStart(11),
    result.adaptive.bestVariantShare.toFixed(3).padStart(11),
    (result.adaptive.decision.done ? result.adaptive.decision.winner : "running").padStart(11),
  ];
  console.log(row.join(" "));
}

console.log(`\n${queries} queries per scenario, Thompson sampling, seed 1. Lower regret is better.`);
