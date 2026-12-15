import { browseWizard } from '../interactive.js';
import { CliError } from '../output.js';
import type { CommandHandler } from './context.js';

/** `cova browse`: the test browser – pick tests, then run them in the live dashboard. Needs a terminal. */
export const browseCommand: CommandHandler = async ({ values, interactive, selection }) => {
  if (!interactive) {
    throw new CliError(
      '"cova browse" needs a terminal. List tests with "cova list --tests", run some with "cova run -- <file>:<line>".',
      2,
    );
  }
  return browseWizard(selection(), { stage: values.stage, browsers: values.browsers, plain: values.plain });
};
