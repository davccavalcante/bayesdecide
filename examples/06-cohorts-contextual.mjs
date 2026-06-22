// Per-cohort categorical context, the discrete form of a contextual bandit. The
// same variant can win for one audience and lose for another. Conditioning the
// posteriors on a cohort keeps those regimes separate instead of pooling them
// into one misleading average. Run it with: node examples/06-cohorts-contextual.mjs

import { createExperiment } from "../dist/index.js";

const experiment = createExperiment({
  seed: 1,
  variants: [{ id: "formal" }, { id: "casual" }],
});

// New users prefer the casual prompt; enterprise users prefer the formal one.
const truth = {
  "new-user": { formal: 0.45, casual: 0.7 },
  enterprise: { formal: 0.72, casual: 0.4 },
};
const rng = mulberry(13);

for (const cohort of ["new-user", "enterprise"]) {
  for (let query = 0; query < 800; query += 1) {
    const { variant } = experiment.select(cohort);
    experiment.observe(variant, rng() < truth[cohort][variant] ? 1 : 0, cohort);
  }
}

for (const cohort of ["new-user", "enterprise"]) {
  console.log(`${cohort}: best=${experiment.best(cohort)}`);
  for (const report of experiment.report(cohort)) {
    console.log(`  ${report.variant.padEnd(8)} mean=${report.mean.toFixed(3)}`);
  }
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
