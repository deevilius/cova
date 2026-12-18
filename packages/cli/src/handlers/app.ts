import { app } from '../commands/app.js';
import { interactiveMenu } from '../interactive.js';
import { CliError } from '../output.js';
import { version } from '../version.js';
import type { CommandHandler } from './context.js';

/** `cova app`: COVA Studio, the web app, on 127.0.0.1. */
export const appCommand: CommandHandler = async ({ values }) => {
  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536)) {
    throw new CliError(`--port must be a number between 1 and 65535, not "${values.port}".`, 2);
  }
  return app(version, { open: values.open ?? !process.env.CI, port });
};

/** `cova tui`: the terminal app, until COVA Studio covers everything it does. */
export const tuiCommand: CommandHandler = async ({ selection }) => interactiveMenu(selection(), version);
