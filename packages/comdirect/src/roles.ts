import { secret } from '@comdirect-qa/tyrell-core';

/**
 * Roles of **test** customers and users. Real customer accounts must never be used in automated tests.
 *
 * - `kunde` – test customer with a current account
 * - `depotkunde` – test customer with a securities account (Depot)
 * - `admin` – technical user, e.g. for back-office or API clients
 */
export const roles = ['kunde', 'depotkunde', 'admin'] as const;

export type Role = (typeof roles)[number];

/** Name of the variable holding a credential: `<STAGE>_<ROLE>_<USERNAME|PASSWORD>`, e.g. `INT_DEPOTKUNDE_PASSWORD`. */
export function credentialVariable(stage: string, role: string, field: 'username' | 'password'): string {
  const normalise = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  return `${normalise(stage)}_${normalise(role)}_${field.toUpperCase()}`;
}

/**
 * Credentials of test customers following the naming convention – values come from Jenkins credentials or `.env.<stage>`,
 * never from the repository.
 *
 * @example
 * credentials: testCustomers('int', ['kunde', 'depotkunde'])
 * // → { kunde: { username: secret('INT_KUNDE_USERNAME'), password: secret('INT_KUNDE_PASSWORD') }, … }
 */
export function testCustomers(stage: string, customerRoles: readonly string[] = roles) {
  return Object.fromEntries(
    customerRoles.map((role) => [
      role,
      {
        username: secret(credentialVariable(stage, role, 'username')),
        password: secret(credentialVariable(stage, role, 'password')),
      },
    ]),
  );
}
