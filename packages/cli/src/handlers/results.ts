import { resultsWizard } from '../interactive.js';
import { CliError } from '../output.js';
import type { CommandHandler } from './context.js';

/** `cova results`: the results of the last runs, with failures, traces and reports. Needs a terminal. */
export const resultsCommand: CommandHandler = async ({ interactive, selection }) => {
  if (!interactive) {
    throw new CliError(
      '"cova results" needs a terminal. Open a report with "cova report", collect them with "cova report --collect <dir>".',
      2,
    );
  }
  return resultsWizard(selection());
};
