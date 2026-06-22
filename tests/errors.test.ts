import { describe, expect, it } from "vitest";
import { BayesDecideError, invariant } from "../src/errors.js";

describe("errors", () => {
  it("carries a stable code and name", () => {
    const error = new BayesDecideError("INVALID_CONFIG", "bad config");
    expect(error.code).toBe("INVALID_CONFIG");
    expect(error.name).toBe("BayesDecideError");
    expect(error.message).toBe("bad config");
    expect(error).toBeInstanceOf(Error);
  });

  it("invariant throws with the code on a falsy condition", () => {
    expect(() => invariant(false, "INVALID_STATE", "nope")).toThrow(BayesDecideError);
    expect(() => invariant(true, "INVALID_STATE", "ok")).not.toThrow();
    try {
      invariant(0, "NUMERIC", "boom");
    } catch (error) {
      expect((error as BayesDecideError).code).toBe("NUMERIC");
    }
  });
});
