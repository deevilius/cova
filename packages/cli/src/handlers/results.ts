import { printResults } from '@comdirect-qa/cova-engine/commands/results.js';
import type { CommandHandler } from './context.js';

/** `cova results`: the results of the last runs with their failed and flaky tests. */
export const resultsCommand: CommandHandler = async ({ values, selection }) => {
  const chosen = selection();
  return printResults(chosen.projects.length > 0 ? chosen.projects : chosen.candidates, {
    json: values.json,
  });
};
