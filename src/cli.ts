import { CliError } from "./errors.js";
import { processStreams } from "./output.js";
import { helpText, run } from "./run.js";
import { cliRuntime } from "./runtime.js";

const argv = process.argv.slice(2);

try {
  if (argv.length === 0 || argv.includes("--help") || argv[0] === "help") {
    processStreams.out(`${helpText()}\n`);
    process.exit(0);
  }
  await run(argv, cliRuntime(process.env, processStreams));
} catch (error) {
  processStreams.err(`${message(error)}\n`);
  process.exit(1);
}

function message(error: unknown): string {
  if (error instanceof CliError) return error.message;
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}
