import { docs } from '../commands/docs';
import type { CommandHandler } from './context';

/** `cova docs`: the documentation in the browser. */
export const docsCommand: CommandHandler = async ({ args }) => docs(args[0]);
