import { browseTests } from '@comdirect-qa/cova-engine/commands/browse.js';
import type { CommandHandler } from './context.js';

/** `cova browse [words…]`: find tests by file, title and tag, with the location to run each. */
export const browseCommand: CommandHandler = async ({ args, values, selection }) => {
  const chosen = selection();
  return browseTests(
    chosen.projects.length > 0 ? chosen.projects : chosen.candidates,
    args,
    values.tag ?? [],
  );
};
