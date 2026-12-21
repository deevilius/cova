import { docs } from '@comdirect-qa/cova-engine/commands/docs.js';
import type { CommandHandler } from './context.js';

/** `cova docs`: the documentation in the browser. */
export const docsCommand: CommandHandler = async ({ args }) => docs(args[0]);
