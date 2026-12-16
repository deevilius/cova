import type { Stage } from './environments';

/**
 * Addresses of the comdirect systems under test, per stage – the one place to maintain them.
 *
 * TODO(work PC): replace the placeholder addresses (`*.placeholder.invalid`) with the real ones.
 * `cova doctor` fails for every stage that still uses a placeholder.
 */
export const systems = {
  'comdirect-web': {
    dev: 'https://comdirect-web.dev.placeholder.invalid/',
    feat: 'https://comdirect-web.feat.placeholder.invalid/',
    test: 'https://comdirect-web.test.placeholder.invalid/',
    prod: 'https://comdirect-web.prod.placeholder.invalid/',
  },
  'comdirect-api': {
    dev: 'https://comdirect-api.dev.placeholder.invalid/',
    feat: 'https://comdirect-api.feat.placeholder.invalid/',
    test: 'https://comdirect-api.test.placeholder.invalid/',
    prod: 'https://comdirect-api.prod.placeholder.invalid/',
  },
  protrader: {
    dev: 'https://protrader.dev.placeholder.invalid/',
    feat: 'https://protrader.feat.placeholder.invalid/',
    test: 'https://protrader.test.placeholder.invalid/',
    prod: 'https://protrader.prod.placeholder.invalid/',
  },
} as const satisfies Record<string, Record<Stage, string>>;

/** A comdirect system with addresses in {@link systems}, e.g. `protrader`. */
export type System = keyof typeof systems;

/**
 * Address of a comdirect system in a stage, e.g. `systemUrl('protrader', 'test')`.
 * Use it for `baseUrl` / `apiUrl` in `comdirectEnvironment(...)` instead of writing the address into the project.
 */
export function systemUrl(system: System, stage: Stage): string {
  const addresses: Record<Stage, string> | undefined = systems[system];
  if (!addresses) {
    throw new Error(`Unknown comdirect system "${system}". Known: ${Object.keys(systems).join(', ')}`);
  }
  return addresses[stage];
}
