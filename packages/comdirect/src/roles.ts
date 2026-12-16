import { secret } from '@comdirect-qa/cova-core';

/**
 * Roles of **test** customers and users. Real customer accounts must never be used in automated tests.
 *
 * - `customer` – test customer with a current account
 * - `investor` – test customer with a securities account
 * - `admin` – technical user, e.g. for back-office or API clients
 */
export const roles = ['customer', 'investor', 'admin'] as const;

export type Role = (typeof roles)[number];

/** Name of the variable holding a credential: `<STAGE>_<ROLE>_<USERNAME|PASSWORD>`, e.g. `TEST_INVESTOR_PASSWORD`. */
export function credentialVariable(stage: string, role: string, field: 'username' | 'password'): string {
  const normalise = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  return `${normalise(stage)}_${normalise(role)}_${field.toUpperCase()}`;
}

/**
 * Credentials of test customers following the naming convention – values come from Jenkins credentials or `.env.<stage>`,
 * never from the repository.
 *
 * @example
 * credentials: testCustomers('test', ['customer', 'investor'])
 * // → { customer: { username: secret('TEST_CUSTOMER_USERNAME'), password: secret('TEST_CUSTOMER_PASSWORD') }, … }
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
