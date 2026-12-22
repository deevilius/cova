/** Stands for the name of the environment in an address pattern: `https://shop.{env}.example.com/`. */
export const ENVIRONMENT_PLACEHOLDER = '{env}';

/** What is wrong with an address pattern, or undefined. */
export function addressPatternProblem(pattern: string): string | undefined {
  if (!pattern.includes(ENVIRONMENT_PLACEHOLDER)) {
    return `must contain ${ENVIRONMENT_PLACEHOLDER} where the name of the environment belongs, e.g. https://shop.{env}.example.com/`;
  }
  return isHttpUrl(expandAddress(pattern, 'test00')) ? undefined : 'must be an http(s) address';
}

/** The address of an environment: the pattern with the name of the environment filled in. */
export function expandAddress(pattern: string, environment: string): string {
  return pattern.replaceAll(ENVIRONMENT_PLACEHOLDER, environment);
}

export interface AddressException {
  system: string;
  environment: string;
  address: string;
}

const EXCEPTION = /^([a-z0-9-]+):([a-z0-9-]+)=(\S+)$/;

/**
 * Addresses that don't follow the pattern: `<system>:<environment>=<address>`, separated by commas, e.g.
 * `protrader:test19=https://trader-old.example.com/`. Throws for an entry it can't read, without repeating the value.
 */
export function parseAddressExceptions(text: string): AddressException[] {
  return text
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry, index) => {
      const [, system, environment, address] = EXCEPTION.exec(entry) ?? [];
      if (!system || !environment || !address || !isHttpUrl(address)) {
        throw new Error(
          `entry ${index + 1} must look like <system>:<environment>=<address>, e.g. protrader:test19=https://trader.example.com/`,
        );
      }
      return { system, environment, address };
    });
}

function isHttpUrl(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
