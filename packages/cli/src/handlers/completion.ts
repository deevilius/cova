import { completionScript } from '../commands/completion';
import { CliError } from '../output';
import type { CommandHandler } from './context';

/** `cova completion`: prints the tab completion script for a shell. */
export const completionCommand: CommandHandler = async ({ args }) => {
  const [shell] = args;
  if (!shell) {
    throw new CliError('Usage: cova completion <powershell|bash>', 2);
  }
  process.stdout.write(completionScript(shell));
  return 0;
};
