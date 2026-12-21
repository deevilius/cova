import { createRequire } from 'node:module';

/** Version of the CLI package, from its package.json (outside `src`, so it is read at runtime). */
export const version: string = (createRequire(import.meta.url)('../package.json') as { version: string })
  .version;
