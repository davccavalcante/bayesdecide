// The BayesDecide command-line interface. Simulate a multi-variant experiment to
// see the Thompson bandit cut regret against a uniform A/B test, or replay a
// sequence of outcomes to inspect the learned report and the stopping decision.
// Exit codes follow the sysexits convention: 0 ok, 1 error, 64 usage, 65 data,
// 66 no input.

import packageJson from "../../package.json" with { type: "json" };
import { parseArgs } from "./args.js";
import { type CommandResult, runReplay, runSimulate } from "./commands.js";

const HELP = `bayesdecide, Bayesian bandits for continuous prompt experimentation

Usage:
  bayesdecide simulate [--n N] [--variants V] [--confidence C] [--seed S]
  bayesdecide replay [file] [--confidence C]
  bayesdecide help
  bayesdecide --version

simulate  Run the Thompson bandit over a synthetic multi-variant experiment and
          compare its regret and traffic allocation to a uniform A/B test.
replay    Read whitespace-separated "variant reward" pairs from a file or stdin
          and print the learned report and the stopping decision.

Exit codes: 0 ok, 1 error, 64 usage, 65 data error, 66 missing input.
`;

function runCli(argv: readonly string[]): CommandResult {
  const args = parseArgs(argv);
  if (args.versionFlag) {
    return { code: 0, stdout: `${(packageJson as { version: string }).version}\n`, stderr: "" };
  }
  switch (args.command) {
    case undefined:
    case "help":
      return { code: 0, stdout: HELP, stderr: "" };
    case "simulate":
      return runSimulate(args);
    case "replay":
      return runReplay(args);
    default:
      return { code: 64, stdout: "", stderr: `unknown command "${args.command}"\n\n${HELP}` };
  }
}

const result = runCli(process.argv.slice(2));
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
process.exit(result.code);
