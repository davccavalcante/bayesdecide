// The non-human entity (NHE) loop. A non-human entity generates its own prompt
// variants; BayesDecide is the decision layer it closes over them, choosing
// which to serve under uncertainty and learning from the outcome. The prompt
// router is dependency injected: it takes a generate function, so it binds to
// any model backend (the Vercel AI SDK, Mastra, Genkit, a raw fetch) without a
// hard dependency. Run it with: node examples/05-agent-loop-nhe.mjs

import { createPromptRouter } from "../dist/adapter/index.js";
import { createExperiment } from "../dist/index.js";

// Prompt variants a non-human entity proposed for the same task.
const prompts = {
  "v1-plain": "Summarize the document.",
  "v2-structured": "Summarize the document as three bullet points.",
  "v3-roleplay": "You are an editor. Summarize the document for a busy executive.",
};

const experiment = createExperiment({ seed: 2, confidence: 0.95, minTrials: 50 });
const router = createPromptRouter({ experiment, prompts });

// A stand-in model call and an automated scorer. In production, generate would
// call the real backend and score would be a judge or a user signal.
const rng = mulberry(5);
const quality = { "v1-plain": 0.5, "v2-structured": 0.72, "v3-roleplay": 0.6 };

for (let step = 0; step < 800; step += 1) {
  await router.run(
    (prompt) => `model output for: ${prompt}`,
    (_output, routed) => (rng() < quality[routed.variant] ? 1 : 0),
  );
}

console.log("report:", experiment.report().map((r) => ({
  variant: r.variant,
  mean: Number(r.mean.toFixed(3)),
  probabilityBest: Number(r.probabilityBest.toFixed(3)),
})));
const decision = experiment.decide();
console.log("promoted:", decision.done ? decision.best : "still exploring");

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
