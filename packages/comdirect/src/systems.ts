import {
  addressPatternProblem,
  expandAddress,
  localSettings,
  parseAddressExceptions,
} from '@comdirect-qa/cova-core';

/**
 * The comdirect systems under test and the variable that holds their address pattern, e.g.
 * `COMDIRECT_WEB_URL=https://web.{env}.example.com/`. The real patterns are internal host names and never go into the
 * repository: they come from COVA Studio (Connections), `.env` or Jenkins. Without them every address is a placeholder
 * (`*.placeholder.invalid`) and `cova doctor` fails.
 */
export const systems = {
  'comdirect-web': 'COMDIRECT_WEB_URL',
  'comdirect-api': 'COMDIRECT_API_URL',
  protrader: 'PROTRADER_URL',
} as const satisfies Record<string, string>;

/** Holds single addresses that don't follow the pattern: `protrader:test19=https://…, comdirect-web:dev07=https://…`. */
export const EXCEPTIONS_VARIABLE = 'COMDIRECT_URL_EXCEPTIONS';

/** A comdirect system, e.g. `protrader`. */
export type System = keyof typeof systems;

/** Returns the address of a system in an environment. */
export type AddressBook = (system: System, environment: string) => string;

/** Reads the address patterns and exceptions once, for looking up the addresses of many environments. */
export function addressBook(
  setting: (variable: string) => string | undefined = localSettings(),
): AddressBook {
  const exceptions = readExceptions(setting(EXCEPTIONS_VARIABLE));
  return (system, environment) => {
    const variable: string | undefined = systems[system];
    if (!variable) {
      throw new Error(`Unknown comdirect system "${system}". Known: ${Object.keys(systems).join(', ')}`);
    }
    const exception = exceptions.find(
      (entry) => entry.system === system && entry.environment === environment,
    );
    if (exception) {
      return exception.address;
    }
    const pattern = setting(variable) ?? `https://${system}.{env}.placeholder.invalid/`;
    const problem = addressPatternProblem(pattern);
    if (problem) {
      throw new Error(`${variable} ${problem}`);
    }
    return expandAddress(pattern, environment);
  };
}

function readExceptions(text: string | undefined) {
  try {
    const exceptions = parseAddressExceptions(text ?? '');
    const unknown = exceptions.find(({ system }) => !(system in systems));
    if (unknown) {
      throw new Error(`unknown system "${unknown.system}", known: ${Object.keys(systems).join(', ')}`);
    }
    return exceptions;
  } catch (error) {
    throw new Error(`${EXCEPTIONS_VARIABLE}: ${(error as Error).message}`, { cause: error });
  }
}

/** Address of a comdirect system in one environment, e.g. `systemUrl('protrader', 'test21')`. */
export function systemUrl(system: System, environment: string): string {
  return addressBook()(system, environment);
}
