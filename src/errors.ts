// The single error type raised across BayesDecide. A discriminated `code` keeps
// programmatic handling stable while the message stays human readable.

export type BayesDecideErrorCode =
  | "INVALID_CONFIG"
  | "INVALID_PRIOR"
  | "INVALID_OBSERVATION"
  | "INVALID_VARIANT"
  | "INVALID_STATE"
  | "INVALID_SNAPSHOT"
  | "NUMERIC";

export class BayesDecideError extends Error {
  override readonly name = "BayesDecideError";
  readonly code: BayesDecideErrorCode;

  constructor(code: BayesDecideErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export function invariant(
  condition: unknown,
  code: BayesDecideErrorCode,
  message: string,
): asserts condition {
  if (!condition) {
    throw new BayesDecideError(code, message);
  }
}
