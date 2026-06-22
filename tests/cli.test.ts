import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "cli", "index.ts");

interface RunResult {
  code: number;
  stdout: string;
}

// Spawn the CLI as a single Node process via the tsx loader, never the tsx
// wrapper binary, so the exit code reported is the CLI's own.
function run(args: string[], input?: string): RunResult {
  try {
    const stdout = execFileSync(
      "node",
      ["--import", "tsx", cli, ...args],
      input === undefined ? { encoding: "utf8" } : { input, encoding: "utf8" },
    );
    return { code: 0, stdout };
  } catch (error) {
    const failure = error as { status?: number; stdout?: string };
    return { code: failure.status ?? 1, stdout: failure.stdout ?? "" };
  }
}

describe("BayesDecide CLI", () => {
  it("prints help and version", () => {
    expect(run(["help"]).stdout).toContain("bayesdecide");
    expect(run(["--version"]).stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("simulates and reports a large regret reduction over a uniform A/B test", () => {
    const { code, stdout } = run(["simulate", "--n", "500", "--variants", "4", "--seed", "1"]);
    expect(code).toBe(0);
    const result = JSON.parse(stdout) as {
      variants: number;
      adaptive: { bestVariantShare: number };
      uniform: { bestVariantShare: number };
      regretReduction: number;
    };
    expect(result.variants).toBe(4);
    expect(result.adaptive.bestVariantShare).toBeGreaterThan(result.uniform.bestVariantShare);
    expect(result.regretReduction).toBeGreaterThan(0.3);
  });

  it("replays variant-reward pairs from stdin", () => {
    const { code, stdout } = run(["replay"], "a 1 a 1 b 0 b 0");
    expect(code).toBe(0);
    expect((JSON.parse(stdout) as { observations: number }).observations).toBe(4);
  });

  it("rejects an unknown command with usage code 64", () => {
    expect(run(["bogus"]).code).toBe(64);
  });
});
