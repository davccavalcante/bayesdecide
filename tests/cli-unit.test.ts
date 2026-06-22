import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { numberFlag, parseArgs } from "../src/cli/args.js";
import { runReplay, runSimulate } from "../src/cli/commands.js";

describe("CLI args", () => {
  it("parses command, flags, positionals, and the version flag", () => {
    const args = parseArgs(["simulate", "--n", "10", "--seed=2", "extra", "--flag"]);
    expect(args.command).toBe("simulate");
    expect(args.flags.get("n")).toBe("10");
    expect(args.flags.get("seed")).toBe("2");
    expect(args.flags.get("flag")).toBe(true);
    expect(args.positionals).toEqual(["extra"]);
    expect(parseArgs(["--version"]).versionFlag).toBe(true);
    expect(parseArgs(["-v"]).versionFlag).toBe(true);
  });

  it("reads numeric flags with a fallback", () => {
    const flags = new Map<string, string | boolean>([
      ["n", "42"],
      ["bad", "x"],
    ]);
    expect(numberFlag(flags, "n", 1)).toBe(42);
    expect(numberFlag(flags, "bad", 7)).toBe(7);
    expect(numberFlag(flags, "missing", 5)).toBe(5);
  });
});

describe("runSimulate", () => {
  it("runs the bandit and reports a regret reduction", () => {
    const result = runSimulate(parseArgs(["simulate", "--n", "400", "--seed", "1"]));
    expect(result.code).toBe(0);
    const json = JSON.parse(result.stdout) as { regretReduction: number };
    expect(json.regretReduction).toBeGreaterThan(0);
  });

  it("rejects bad flags", () => {
    expect(runSimulate(parseArgs(["simulate", "--n", "0"])).code).toBe(64);
    expect(runSimulate(parseArgs(["simulate", "--variants", "1"])).code).toBe(64);
  });
});

describe("runReplay", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "bayesdecide-cli-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("folds variant-reward pairs from a file", () => {
    const file = join(dir, "outcomes.txt");
    writeFileSync(file, "a 1 a 0 b 1 b 1", "utf8");
    const result = runReplay(parseArgs(["replay", file]));
    expect(result.code).toBe(0);
    expect((JSON.parse(result.stdout) as { observations: number }).observations).toBe(4);
  });

  it("rejects odd token counts and out-of-range rewards", () => {
    const odd = join(dir, "odd.txt");
    writeFileSync(odd, "a 1 b", "utf8");
    expect(runReplay(parseArgs(["replay", odd])).code).toBe(65);
    const bad = join(dir, "bad.txt");
    writeFileSync(bad, "a 1.5", "utf8");
    expect(runReplay(parseArgs(["replay", bad])).code).toBe(65);
  });

  it("reports missing input", () => {
    expect(runReplay(parseArgs(["replay", join(dir, "nope.txt")])).code).toBe(66);
  });
});
