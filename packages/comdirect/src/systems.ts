import type { Stage } from './environments';

/**
 * Addresses of the comdirect systems under test, per stage – the one place to maintain them. A system can have further
 * environments besides the stages, e.g. `test00`, the acceptance environment of the nightly run.
 *
 * TODO(work PC): replace the placeholder addresses (`*.placeholder.invalid`) with the real ones.
 * `cova doctor` fails for every stage that still uses a placeholder.
 */
export const systems = {
  'comdirect-web': {
    dev: 'https://comdirect-web.dev.placeholder.invalid/',
    feat: 'https://comdirect-web.feat.placeholder.invalid/',
    test: 'https://comdirect-web.test.placeholder.invalid/',
    test00: 'https://comdirect-web.test00.placeholder.invalid/',
    prod: 'https://www.comdirect.de/',
  },
  'comdirect-api': {
    dev: 'https://comdirect-api.dev.placeholder.invalid/',
    feat: 'https://comdirect-api.feat.placeholder.invalid/',
    test: 'https://comdirect-api.test.placeholder.invalid/',
    test00: 'https://comdirect-api.test00.placeholder.invalid/',
    prod: 'https://comdirect-api.prod.placeholder.invalid/',
  },
  protrader: {
    dev: 'https://protrader.dev.placeholder.invalid/',
    feat: 'https://protrader.feat.placeholder.invalid/',
    test: 'https://protrader.test.placeholder.invalid/',
    prod: 'https://protrader.prod.placeholder.invalid/',
  },
} as const satisfies Record<string, Record<Stage, string> & { test00?: string }>;

/** A comdirect system with addresses in {@link systems}, e.g. `protrader`. */
export type System = keyof typeof systems;

/**
 * Address of a comdirect system in a stage or another environment it has, e.g. `systemUrl('protrader', 'test')`.
 * Use it for `baseUrl` / `apiUrl` in `comdirectEnvironment(...)` instead of writing the address into the project.
 */
export function systemUrl<S extends System>(system: S, environment: keyof (typeof systems)[S]): string {
  const addresses: Partial<Record<PropertyKey, string>> | undefined = systems[system];
  if (!addresses) {
    throw new Error(`Unknown comdirect system "${system}". Known: ${Object.keys(systems).join(', ')}`);
  }
  const address = addresses[environment];
  if (!address) {
    throw new Error(`${system} has no address for "${String(environment)}".`);
  }
  return address;
}
