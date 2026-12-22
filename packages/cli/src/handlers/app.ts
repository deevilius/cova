import { app } from '@comdirect-qa/cova-server/app.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import { version } from '@comdirect-qa/cova-engine/version.js';
import type { CommandHandler } from './context.js';

/** `cova app`: COVA Studio, the web app, on 127.0.0.1. */
export const appCommand: CommandHandler = async ({ values }) => {
  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536)) {
    throw new CliError(`--port must be a number between 1 and 65535, not "${values.port}".`, 2);
  }
  return app(version, {
    open: values.open ?? !process.env.CI,
    port,
    window: values.window ?? true,
    demo: values.demo ?? false,
  });
};
