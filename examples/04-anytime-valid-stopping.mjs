// Anytime-valid stopping. The default Bayesian rule is a sound decision
// heuristic, but its threshold is not an error-controlled test under repeated
// peeking. The "anytime-valid" mode is the formal counterpart: a confidence
// sequence whose error rate holds no matter how often you check, so you can
// peek after every observation and stop the instant the leader separates.
//
// Clean best-arm identification needs both arms sampled, so this demo allocates
// evenly (round-robin) rather than letting Thompson exploitation starve the
// losing arm. Run it with: node examples/04-anytime-valid-stopping.mjs

import { createExperiment } from "../dist/index.js";

const truth = { control: 0.4, treatment: 0.75 };
const order = Object.keys(truth);
const rng = mulberry(9);

const experiment = createExperiment({
  seed: 1,
  stopping: "anytime-valid",
  confidence: 0.95, // alpha defaults to 1 - confidence = 0.05
  variants: order.map((id) => ({ id })),
  minTrials: 40,
});

let stoppedAt = null;
for (let step = 1; step <= 4000; step += 1) {
  const variant = order[step % order.length]; // even, exploratory allocation
  experiment.observe(variant, rng() < truth[variant] ? 1 : 0);
  const decision = experiment.decide(); // peeking every single step is allowed
  if (decision.done) {
    stoppedAt = step;
    console.log(
      `stopped at ${step} observations: winner=${decision.best} ` +
        `reason=${decision.reason} guaranteed confidence=${decision.probabilityBest}`,
    );
    break;
  }
}

if (stoppedAt === null) console.log("no separation within the horizon");

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
