import type { CommandSpec } from '../commandSpec';
import { CliError } from '../output';
import { aiCommand } from './ai';
import { completionCommand } from './completion';
import { confluenceCommand } from './confluence';
import type { CommandContext, CommandHandler } from './context';
import { debugCommand } from './debug';
import { docsCommand } from './docs';
import { doctorCommand } from './doctor';
import { listCommand } from './list';
import { newCommand } from './new';
import { recordCommand } from './record';
import { reportCommand } from './report';
import { runCommand } from './run';
import { subcommand } from './subcommand';
import { uiCommand } from './ui';

export { type CliValues, type CommandContext, type CommandHandler, createContext } from './context';
export { confirmOverwrite } from './new';
export { subcommand } from './subcommand';

/** How `cova <name>` is carried out. */
export interface CommandDefinition {
  handler: CommandHandler;
  /** Old subcommands with what replaces them, e.g. `cova new env` → `cova new stage`. */
  renamedSubcommands?: Record<string, string>;
  /** At a terminal, a missing subcommand opens the menu's wizard (the handler gets no `subcommand`). */
  wizardWithoutSubcommand?: boolean;
}

/**
 * The handler of every command in `commandSpecs`, by name. Kept apart from `commandSpec.ts`, which stays pure data:
 * help and completion import it, and the handlers import the interactive menu.
 */
export const commands: Record<string, CommandDefinition> = {
  run: { handler: runCommand },
  debug: { handler: debugCommand },
  ui: { handler: uiCommand },
  record: { handler: recordCommand },
  report: { handler: reportCommand },
  list: { handler: listCommand },
  doctor: { handler: doctorCommand },
  new: {
    handler: newCommand,
    renamedSubcommands: { env: 'cova new stage', environment: 'cova new stage' },
    wizardWithoutSubcommand: true,
  },
  ai: { handler: aiCommand, wizardWithoutSubcommand: true },
  docs: { handler: docsCommand },
  confluence: { handler: confluenceCommand },
  completion: { handler: completionCommand },
};

/** The definition of a command, or an error for a command in the help that has no handler. */
export function commandDefinition(spec: CommandSpec): CommandDefinition {
  const definition = commands[spec.name];
  if (!definition) {
    throw new CliError(`"cova ${spec.name}" is not implemented.`);
  }
  return definition;
}

/**
 * The validated subcommand of `new`, `ai` and `confluence` (`args[0]`), or an error with what exists.
 * `undefined` for commands without subcommands, and when a missing one opens a wizard at a terminal.
 */
export function resolveSubcommand(
  spec: CommandSpec,
  args: string[],
  interactive: boolean,
): string | undefined {
  if (!spec.subcommands) {
    return undefined;
  }
  const definition = commandDefinition(spec);
  if (!args[0] && interactive && definition.wizardWithoutSubcommand) {
    return undefined;
  }
  return subcommand(spec, args[0], definition.renamedSubcommands);
}

/** Runs the handler of `context.spec` and returns its exit code. */
export async function dispatch(context: CommandContext): Promise<number> {
  return commandDefinition(context.spec).handler(context);
}
