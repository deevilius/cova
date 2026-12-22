import type { CommandSpec } from '@comdirect-qa/cova-engine/commandSpec.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import { aiCommand } from './ai.js';
import { appCommand } from './app.js';
import { browseCommand } from './browse.js';
import { browserCommand } from './browser.js';
import { completionCommand } from './completion.js';
import { confluenceCommand } from './confluence.js';
import { jiraCommand } from './jira.js';
import type { CommandContext, CommandHandler } from './context.js';
import { debugCommand } from './debug.js';
import { docsCommand } from './docs.js';
import { doctorCommand } from './doctor.js';
import { listCommand } from './list.js';
import { newCommand } from './new.js';
import { octaneCommand } from './octane.js';
import { qaCommand } from './qa.js';
import { recordCommand } from './record.js';
import { releaseCommand } from './release.js';
import { reportCommand } from './report.js';
import { resultsCommand } from './results.js';
import { runCommand } from './run.js';
import { subcommand } from './subcommand.js';
import { uiCommand } from './ui.js';

export { type CliValues, type CommandContext, type CommandHandler, createContext } from './context.js';
export { confirmOverwrite } from './new.js';
export { subcommand } from './subcommand.js';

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
  app: { handler: appCommand },
  run: { handler: runCommand },
  browse: { handler: browseCommand },
  browser: { handler: browserCommand },
  debug: { handler: debugCommand },
  ui: { handler: uiCommand },
  record: { handler: recordCommand },
  report: { handler: reportCommand },
  results: { handler: resultsCommand },
  list: { handler: listCommand },
  doctor: { handler: doctorCommand },
  new: {
    handler: newCommand,
    renamedSubcommands: { env: 'cova new stage', environment: 'cova new stage' },
    wizardWithoutSubcommand: true,
  },
  ai: { handler: aiCommand, wizardWithoutSubcommand: true },
  docs: { handler: docsCommand },
  qa: { handler: qaCommand },
  release: { handler: releaseCommand },
  octane: { handler: octaneCommand },
  confluence: { handler: confluenceCommand },
  jira: { handler: jiraCommand },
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
