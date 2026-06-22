import { describe, expect, it } from "vitest";
import { betaCdf, betaln, betaQuantile, lgamma } from "../src/mathspecial.js";

describe("special functions", () => {
  it("reproduces known log-gamma identities", () => {
    // gamma(5) = 4! = 24.
    expect(Math.exp(lgamma(5))).toBeCloseTo(24, 6);
    // gamma(1) = 1, gamma(0.5) = sqrt(pi).
    expect(Math.exp(lgamma(1))).toBeCloseTo(1, 10);
    expect(Math.exp(lgamma(0.5))).toBeCloseTo(Math.sqrt(Math.PI), 8);
  });

  it("computes the log-beta function", () => {
    // B(1, 1) = 1, so log B = 0.
    expect(betaln(1, 1)).toBeCloseTo(0, 10);
    // B(2, 3) = 1/12.
    expect(Math.exp(betaln(2, 3))).toBeCloseTo(1 / 12, 10);
  });

  it("gives the Beta(1, 1) CDF as the identity and inverts it", () => {
    expect(betaCdf(0.3, 1, 1)).toBeCloseTo(0.3, 10);
    expect(betaCdf(0, 5, 5)).toBe(0);
    expect(betaCdf(1, 5, 5)).toBe(1);
    expect(betaQuantile(0.5, 1, 1)).toBeCloseTo(0.5, 8);
    expect(betaQuantile(0.5, 5, 5)).toBeCloseTo(0.5, 6);
    expect(betaQuantile(0, 2, 2)).toBe(0);
    expect(betaQuantile(1, 2, 2)).toBe(1);
  });

  it("round-trips the CDF and quantile", () => {
    for (const p of [0.1, 0.4, 0.75, 0.9]) {
      const x = betaQuantile(p, 7, 3);
      expect(betaCdf(x, 7, 3)).toBeCloseTo(p, 6);
    }
  });
});
