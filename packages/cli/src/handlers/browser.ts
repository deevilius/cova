import { runBrowser } from '@comdirect-qa/cova-engine/commands/browser.js';
import type { CommandHandler } from './context.js';

/**
 * `cova browser`: playwright-cli with guard rails. `main` starts it before parsing (its arguments belong to
 * playwright-cli); this handler only keeps the registry complete, e.g. for the menu.
 */
export const browserCommand: CommandHandler = ({ args }) => runBrowser(args);
