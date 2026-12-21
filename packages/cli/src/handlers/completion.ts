import { completionScript } from '@comdirect-qa/cova-engine/commands/completion.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import type { CommandHandler } from './context.js';

/** `cova completion`: prints the tab completion script for a shell. */
export const completionCommand: CommandHandler = async ({ args }) => {
  const [shell] = args;
  if (!shell) {
    throw new CliError('Usage: cova completion <powershell|bash>', 2);
  }
  process.stdout.write(completionScript(shell));
  return 0;
};
