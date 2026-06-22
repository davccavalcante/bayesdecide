// Distribution smoke test. Exercises the COMPILED artifacts in dist/ (ESM, CJS,
// every public subpath, and the CLI spawned as a single Node process) so a
// broken build is caught before publish. Run after `pnpm run build`.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

let passed = 0;
async function check(name, fn) {
  await fn();
  console.log(`ok ${name}`);
  passed += 1;
}

await check("esm root exports the experiment facade", async () => {
  const mod = await import("../dist/index.js");
  assert.equal(typeof mod.createExperiment, "function");
  const experiment = mod.createExperiment({ seed: 1, variants: [{ id: "a" }, { id: "b" }] });
  const selection = experiment.select();
  assert.ok(["a", "b"].includes(selection.variant));
});

await check("experiment learns the best variant", async () => {
  const { createExperiment } = await import("../dist/index.js");
  const experiment = createExperiment({ seed: 1, strategy: "greedy" });
  experiment.addVariant({ id: "weak" });
  experiment.addVariant({ id: "strong" });
  for (let i = 0; i < 20; i += 1) experiment.observe("strong", 1);
  for (let i = 0; i < 20; i += 1) experiment.observe("weak", 0);
  assert.equal(experiment.best(), "strong");
});

await check("pull selects, runs, and observes in one call", async () => {
  const { createExperiment } = await import("../dist/index.js");
  const experiment = createExperiment({ seed: 1, variants: [{ id: "a" }] });
  const out = await experiment.pull(
    (variant) => variant,
    () => 1,
  );
  assert.equal(out.variant, "a");
  assert.equal(out.reward, 1);
});

await check("beta subpath updates conjugately", async () => {
  const { BetaPosterior } = await import("../dist/beta/index.js");
  const posterior = new BetaPosterior();
  posterior.observeReward(0.75);
  assert.ok(Math.abs(posterior.mean() - 1.75 / 3) < 1e-9);
});

await check("normal subpath tracks a continuous reward mean", async () => {
  const { NormalPosterior } = await import("../dist/normal/index.js");
  const posterior = new NormalPosterior();
  for (const value of [10, 12, 11, 13, 9, 11]) posterior.observe(value);
  // The weak default prior (mean 0) shrinks the sample mean of 11 toward 0,
  // landing near 9.4; the estimate is pulled up from the prior toward the data.
  assert.ok(posterior.mean() > 9 && posterior.mean() < 11);
  assert.equal(posterior.trials, 6);
});

await check("experiment with the normal reward model learns the higher arm", async () => {
  const { createExperiment } = await import("../dist/index.js");
  const experiment = createExperiment({
    seed: 1,
    rewardModel: "normal",
    strategy: "greedy",
    variants: [{ id: "fast" }, { id: "slow" }],
  });
  for (let i = 0; i < 30; i += 1) {
    experiment.observe("fast", 0.9 + (i % 3) * 0.02);
    experiment.observe("slow", 0.2 + (i % 3) * 0.02);
  }
  assert.equal(experiment.best(), "fast");
});

await check("sampler subpath greedily picks the higher mean", async () => {
  const { ThompsonSampler } = await import("../dist/sampler/index.js");
  const { BetaPosterior } = await import("../dist/beta/index.js");
  const sampler = new ThompsonSampler("greedy");
  const posteriors = new Map([
    ["a", new BetaPosterior({ alpha: 2, beta: 8 })],
    ["b", new BetaPosterior({ alpha: 8, beta: 2 })],
  ]);
  assert.equal(sampler.select(posteriors, Math.random).variant, "b");
});

await check("bestarm subpath estimates probability of best", async () => {
  const { probabilityBest } = await import("../dist/bestarm/index.js");
  const { BetaPosterior } = await import("../dist/beta/index.js");
  const posteriors = new Map([
    ["a", new BetaPosterior({ alpha: 20, beta: 80 })],
    ["b", new BetaPosterior({ alpha: 80, beta: 20 })],
  ]);
  const pBest = probabilityBest(posteriors, Math.random, 2000);
  assert.ok(pBest.get("b") > 0.9);
});

await check("promotion subpath stops on a confident winner", async () => {
  const { decideStop } = await import("../dist/promotion/index.js");
  const decision = decideStop(new Map([["a", 0.02], ["b", 0.98]]), 100, { minTrials: 50 });
  assert.equal(decision.done, true);
  assert.equal(decision.best, "b");
});

await check("sequential subpath stops on an anytime-valid winner", async () => {
  const { decideStopAnytimeValid, confidenceSequence } = await import(
    "../dist/sequential/index.js"
  );
  assert.deepEqual(confidenceSequence({ successes: 0, trials: 0 }), [0, 1]);
  const decision = decideStopAnytimeValid(
    new Map([
      ["a", { successes: 90, trials: 100 }],
      ["b", { successes: 10, trials: 100 }],
    ]),
    { alpha: 0.05 },
  );
  assert.equal(decision.done, true);
  assert.equal(decision.best, "a");
});

await check("store subpath separates beliefs by cohort", async () => {
  const { PosteriorStore } = await import("../dist/store/index.js");
  const store = new PosteriorStore();
  for (let i = 0; i < 10; i += 1) store.observe("v", "new", 1);
  for (let i = 0; i < 10; i += 1) store.observe("v", "old", 0);
  assert.ok(store.get("v", "new").mean() > 0.8);
  assert.ok(store.get("v", "old").mean() < 0.2);
});

await check("audit seals and verifies, rejects tampering", async () => {
  const { AuditLog } = await import("../dist/audit/index.js");
  const log = new AuditLog();
  await log.append({ kind: "select", variant: "a", cohort: "default", at: 1 });
  assert.equal(await log.verify(), true);
  const entry = await log.append({
    kind: "observe",
    variant: "a",
    cohort: "default",
    reward: 1,
    at: 2,
  });
  assert.equal(await log.verify(), true);
  entry.event.reward = 0;
  assert.equal(await log.verify(), false);
});

await check("calculator subpath measures bandit acceleration over uniform A/B", async () => {
  const { estimateAcceleration } = await import("../dist/calculator/index.js");
  const result = estimateAcceleration({ trueRates: [0.4, 0.55, 0.7], queries: 800, seed: 1 });
  assert.equal(result.variants, 3);
  assert.ok(result.regretReduction > 0);
  assert.ok(result.adaptive.regret < result.uniform.regret);
});

await check("adapter subpath routes prompts and learns the better one", async () => {
  const { createPromptRouter } = await import("../dist/adapter/index.js");
  const { createExperiment } = await import("../dist/index.js");
  const experiment = createExperiment({ seed: 1, strategy: "greedy" });
  const router = createPromptRouter({ experiment, prompts: { good: "A", weak: "B" } });
  for (let i = 0; i < 30; i += 1) {
    await router.run(
      (prompt) => prompt,
      (_output, routed) => (routed.variant === "good" ? 1 : 0),
    );
  }
  assert.equal(experiment.best(), "good");
});

await check("edge subpath resolves the node-free core and audit", async () => {
  const edge = await import("../dist/edge/index.js");
  assert.equal(typeof edge.createExperiment, "function");
  assert.equal(typeof edge.AuditLog, "function");
});

await check("cjs root bundle is requireable", async () => {
  const require = createRequire(import.meta.url);
  const mod = require("../dist/index.cjs");
  assert.equal(typeof mod.createExperiment, "function");
});

await check("node file store persists and reloads", async () => {
  const { createExperiment } = await import("../dist/index.js");
  const { createFileStore } = await import("../dist/node/index.js");
  const dir = mkdtempSync(join(tmpdir(), "bayesdecide-smoke-"));
  try {
    const store = createFileStore(join(dir, "state.json"));
    const experiment = createExperiment({ seed: 1, variants: [{ id: "a" }] });
    for (let i = 0; i < 5; i += 1) experiment.observe("a", 1);
    store.save(experiment.snapshot());
    const restored = createExperiment({ seed: 1, variants: [{ id: "a" }] });
    restored.load(store.load());
    assert.equal(restored.report()[0].trials, 5);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const cli = fileURLToPath(new URL("../dist/cli/index.js", import.meta.url));

await check("cli prints its version", () => {
  const out = execFileSync("node", [cli, "--version"], { encoding: "utf8" });
  assert.match(out.trim(), /^\d+\.\d+\.\d+$/);
});

await check("cli help mentions bayesdecide", () => {
  const out = execFileSync("node", [cli, "help"], { encoding: "utf8" });
  assert.match(out, /bayesdecide/);
});

await check("cli simulates a multi-variant experiment", () => {
  const out = execFileSync("node", [cli, "simulate", "--n", "500", "--seed", "1"], {
    encoding: "utf8",
  });
  const result = JSON.parse(out);
  assert.equal(result.queries, 500);
  assert.ok(result.regretReduction > 0);
});

await check("cli replay reads variant-reward pairs from stdin", () => {
  const out = execFileSync("node", [cli, "replay"], { input: "a 1 a 0 b 1", encoding: "utf8" });
  assert.equal(JSON.parse(out).observations, 3);
});

await check("cli rejects an unknown command with usage code 64", () => {
  try {
    execFileSync("node", [cli, "bogus"], { encoding: "utf8", stdio: "pipe" });
    assert.fail("should have exited non-zero");
  } catch (error) {
    assert.equal(error.status, 64);
  }
});

console.log(`\n${passed} checks passed`);
