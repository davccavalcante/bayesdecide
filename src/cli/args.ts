// A tiny, dependency-free argv parser for the BayesDecide CLI. The first
// non-flag token is the command; flags are `--key value`, `--key=value`, or a
// bare `--flag` boolean; everything else is a positional.

export interface ParsedArgs {
  readonly command: string | undefined;
  readonly positionals: string[];
  readonly flags: Map<string, string | boolean>;
  readonly versionFlag: boolean;
}

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const flags = new Map<string, string | boolean>();
  const positionals: string[] = [];
  let command: string | undefined;
  let versionFlag = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] as string;
    if (token === "--version" || token === "-v") {
      versionFlag = true;
      continue;
    }
    if (token.startsWith("--")) {
      const body = token.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        flags.set(body.slice(0, eq), body.slice(eq + 1));
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags.set(body, next);
        i += 1;
      } else {
        flags.set(body, true);
      }
      continue;
    }
    if (command === undefined) command = token;
    else positionals.push(token);
  }

  return { command, positionals, flags, versionFlag };
}

// Read a numeric flag with a fallback, ignoring non-numeric values.
export function numberFlag(
  flags: ReadonlyMap<string, string | boolean>,
  name: string,
  fallback: number,
): number {
  const raw = flags.get(name);
  if (typeof raw !== "string") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}
