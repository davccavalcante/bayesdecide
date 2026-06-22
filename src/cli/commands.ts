// Command implementations for the BayesDecide CLI. Each is pure with respect to
// process state: it returns an exit code and the text to print, so the commands
// are straightforward to test. Both run the real bandit from the compiled core.

import { readFileSync } from "node:fs";
import { estimateAcceleration } from "../calculator/index.js";
import { createExperiment } from "../index.js";
import { numberFlag, type ParsedArgs } from "./args.js";

export interface CommandResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

// Simulate a multi-variant experiment with known true reward rates, running the
// Thompson bandit and comparing its realized regret and traffic allocation to a
// uniform equal-split A/B test. Every number comes from real execution.
export function runSimulate(args: ParsedArgs): CommandResult {
  const queries = numberFlag(args.flags, "n", 2000);
  const variantCount = numberFlag(args.flags, "variants", 4);
  const seed = numberFlag(args.flags, "seed", 1);
  const confidence = numberFlag(args.flags, "confidence", 0.95);
  if (!Number.isInteger(queries) || queries < 1) {
    return { code: 64, stdout: "", stderr: "--n must be a positive integer.\n" };
  }
  if (!Number.isInteger(variantCount) || variantCount < 2) {
    return { code: 64, stdout: "", stderr: "--variants must be an integer of at least 2.\n" };
  }

  // True reward rates, spread so the last variant is clearly best. The
  // acceleration calculator runs the real bandit against these rates.
  const trueRate = (i: number): number => 0.4 + (0.3 * i) / (variantCount - 1);
  const rates = Array.from({ length: variantCount }, (_, i) => trueRate(i));
  const measured = estimateAcceleration({ trueRates: rates, queries, seed, confidence });

  const result = {
    queries: measured.queries,
    variants: measured.variants,
    trueBest: measured.trueBest,
    adaptive: {
      bestVariantShare: Number(measured.adaptive.bestVariantShare.toFixed(4)),
      regret: Number(measured.adaptive.regret.toFixed(2)),
      decision: {
        done: measured.adaptive.decision.done,
        winner: measured.adaptive.decision.winner,
        probabilityBest: Number(measured.adaptive.decision.probabilityBest.toFixed(4)),
        reason: measured.adaptive.decision.reason,
      },
    },
    uniform: {
      bestVariantShare: Number(measured.uniform.bestVariantShare.toFixed(4)),
      regret: Number(measured.uniform.regret.toFixed(2)),
    },
    regretReduction: Number(measured.regretReduction.toFixed(4)),
  };
  return { code: 0, stdout: `${JSON.stringify(result, null, 2)}\n`, stderr: "" };
}

// Replay a sequence of "variant reward" pairs (one per line or whitespace
// separated, reward in [0, 1]) and print the learned report and the stopping
// decision.
export function runReplay(args: ParsedArgs): CommandResult {
  let raw: string;
  try {
    const source = args.positionals[0];
    raw = source ? readFileSync(source, "utf8") : readFileSync(0, "utf8");
  } catch (error) {
    return { code: 66, stdout: "", stderr: `cannot read input: ${String(error)}\n` };
  }

  const tokens = raw.split(/\s+/).filter((token) => token.length > 0);
  if (tokens.length === 0 || tokens.length % 2 !== 0) {
    return {
      code: 65,
      stdout: "",
      stderr: 'input must be whitespace-separated "variant reward" pairs.\n',
    };
  }

  const confidence = numberFlag(args.flags, "confidence", 0.95);
  const experiment = createExperiment({ seed: 1, confidence });
  const seen = new Set<string>();
  for (let i = 0; i < tokens.length; i += 2) {
    const variant = tokens[i] as string;
    const reward = Number(tokens[i + 1]);
    if (!Number.isFinite(reward) || reward < 0 || reward > 1) {
      return {
        code: 65,
        stdout: "",
        stderr: `reward for "${variant}" must be a number in [0, 1].\n`,
      };
    }
    if (!seen.has(variant)) {
      experiment.addVariant({ id: variant });
      seen.add(variant);
    }
    experiment.observe(variant, reward);
  }

  const result = {
    observations: tokens.length / 2,
    report: experiment.report(),
    decision: experiment.decide(),
  };
  return { code: 0, stdout: `${JSON.stringify(result, null, 2)}\n`, stderr: "" };
}
