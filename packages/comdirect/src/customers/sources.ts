import type { QueryOracleDatabase, ResolvedEnvironment } from '@comdirect-qa/cova-core';

import { type CustomerCriteria, describeCriteria, type TestCustomer } from './model';

/**
 * Where test customers come from. All database access goes through the `db` ability of the special actor
 * `TestDataManager` – customer actors never touch the database.
 */
export interface CustomerSource {
  /** Shown in the report, e.g. `fixed customers of environment int`. */
  readonly description: string;
  /** `false` if the source ignores products and attributes (fixed customers); the report then says so. */
  readonly checksCriteria?: boolean;
  /** A matching existing customer, or `undefined`. */
  find(criteria: CustomerCriteria, db: QueryOracleDatabase): Promise<TestCustomer | undefined>;
  /** A new matching customer. Throws {@link CustomerCreationUnsupportedError} if the source can't create any. */
  create(criteria: CustomerCriteria, db: QueryOracleDatabase): Promise<TestCustomer>;
  /** Reserves a customer for one test; `false` if someone else holds it. Optional. */
  reserve?(customer: TestCustomer, db: QueryOracleDatabase): Promise<boolean>;
  /** Releases a reservation. Optional, required together with `reserve`. */
  release?(customer: TestCustomer, db: QueryOracleDatabase): Promise<void>;
}

export class CustomerCreationUnsupportedError extends Error {
  constructor(source: string) {
    super(`${source} can't create customers`);
    this.name = 'CustomerCreationUnsupportedError';
  }
}

export class NoMatchingCustomerError extends Error {
  constructor(criteria: CustomerCriteria, source: string) {
    super(`No ${describeCriteria(criteria)} customer available from ${source}`);
    this.name = 'NoMatchingCustomerError';
  }
}

/** A customer handed to an actor, and how to give it back. */
export interface CustomerAcquisition {
  readonly customer: TestCustomer;
  /** How the customer was obtained, for the report. */
  readonly how: 'found' | 'reserved' | 'created' | 'shared';
  /** Remarks for the report, e.g. that a customer could not be held exclusively. */
  readonly warnings: readonly string[];
  /** Gives a reserved customer back; a no-op otherwise. Never throws. */
  release(): Promise<void>;
}

const nothingToRelease = async () => undefined;

/**
 * The policy of COVA for handing out customers:
 * - read-only tests share customers: find one, otherwise create one,
 * - tests that change data (`exclusive`) get a customer of their own: find and reserve one if the source can
 *   reserve, otherwise create a new one. If the source can do neither (fixed customers), the shared customer is used
 *   and the report says so.
 */
export async function acquireCustomer(
  source: CustomerSource,
  criteria: CustomerCriteria,
  options: { exclusive: boolean },
  db: QueryOracleDatabase,
): Promise<CustomerAcquisition> {
  const acquired = (
    customer: TestCustomer,
    how: CustomerAcquisition['how'],
    warnings: string[] = [],
    release: () => Promise<void> = nothingToRelease,
  ): CustomerAcquisition => ({
    customer,
    how,
    warnings: [...uncheckedCriteria(source, criteria), ...warnings],
    release,
  });

  if (!options.exclusive) {
    const found = await source.find(criteria, db);
    return found ? acquired(found, 'found') : acquired(await create(source, criteria, db), 'created');
  }

  if (source.reserve && source.release) {
    const found = await source.find(criteria, db);
    if (found && (await source.reserve(found, db))) {
      const release = source.release.bind(source);
      return acquired(found, 'reserved', [], async () => {
        try {
          await release(found, db);
        } catch (error) {
          console.warn(
            `[cova] Could not release test customer ${found.number ?? found.username}: ${message(error)}`,
          );
        }
      });
    }
  }

  try {
    return acquired(await source.create(criteria, db), 'created');
  } catch (error) {
    if (!(error instanceof CustomerCreationUnsupportedError)) {
      throw error;
    }
    const shared = await source.find(criteria, db);
    if (!shared) {
      throw new NoMatchingCustomerError(criteria, source.description);
    }
    return acquired(shared, 'shared', [
      `${source.description} can neither reserve nor create customers: this test shares its customer with others`,
    ]);
  }
}

function uncheckedCriteria(source: CustomerSource, criteria: CustomerCriteria): string[] {
  const extra = criteria.products.length > 0 || Object.keys(criteria.attributes).length > 0;
  return source.checksCriteria === false && extra
    ? [
        `${source.description} only know the role: products and attributes of "${describeCriteria(criteria)}" are not checked`,
      ]
    : [];
}

async function create(source: CustomerSource, criteria: CustomerCriteria, db: QueryOracleDatabase) {
  try {
    return await source.create(criteria, db);
  } catch (error) {
    if (error instanceof CustomerCreationUnsupportedError) {
      throw new NoMatchingCustomerError(criteria, source.description);
    }
    throw error;
  }
}

/**
 * The fixed test customers of an environment, one per role, from `TEST_CUSTOMER_USERNAME` etc. (see `testCustomers()`).
 * Products and attributes can't be checked: the report says so. Never creates customers.
 */
export class StaticCustomerSource implements CustomerSource {
  readonly description: string;
  readonly checksCriteria = false;

  constructor(private readonly env: ResolvedEnvironment) {
    this.description = `fixed customers of environment ${env.name}`;
  }

  async find(criteria: CustomerCriteria): Promise<TestCustomer | undefined> {
    const credentials = this.env.credentials[criteria.role];
    if (!credentials) {
      return undefined;
    }
    return {
      username: credentials.username,
      password: credentials.password,
      attributes: { role: criteria.role },
    };
  }

  async create(): Promise<TestCustomer> {
    throw new CustomerCreationUnsupportedError(this.description);
  }
}

/** In-memory customers, for unit tests and examples. Can find, reserve and create. */
export class FakeCustomerSource implements CustomerSource {
  readonly description = 'fake customers';
  readonly reserved = new Set<string>();
  readonly created: Array<TestCustomer & { criteria: CustomerCriteria }> = [];
  private sequence = 0;

  constructor(readonly customers: Array<TestCustomer & { criteria: CustomerCriteria }> = []) {}

  async find(criteria: CustomerCriteria): Promise<TestCustomer | undefined> {
    return [...this.customers, ...this.created].find(
      (customer) => matches(customer, criteria) && !this.reserved.has(key(customer)),
    );
  }

  async create(criteria: CustomerCriteria): Promise<TestCustomer> {
    this.sequence += 1;
    const customer = {
      number: `9${String(this.sequence).padStart(9, '0')}`,
      username: `fake-${criteria.role}-${this.sequence}`,
      password: `fake-password-${this.sequence}`,
      attributes: { role: criteria.role, ...criteria.attributes },
      criteria,
    };
    this.created.push(customer);
    return customer;
  }

  async reserve(customer: TestCustomer): Promise<boolean> {
    if (this.reserved.has(key(customer))) {
      return false;
    }
    this.reserved.add(key(customer));
    return true;
  }

  async release(customer: TestCustomer): Promise<void> {
    this.reserved.delete(key(customer));
  }
}

/**
 * Uses `fallback` whenever `primary` can't reach its database (connection refused, unknown host, login denied …) –
 * other errors, e.g. a wrong procedure call, are not hidden.
 */
export function withFallback(primary: CustomerSource, fallback: CustomerSource): CustomerSource {
  const guarded =
    <A extends unknown[], R>(operation: (source: CustomerSource, ...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      try {
        return await operation(primary, ...args);
      } catch (error) {
        if (!isDatabaseUnavailable(error)) {
          throw error;
        }
        console.warn(
          `[cova] ${primary.description} unavailable (${message(error)}) – using ${fallback.description}`,
        );
        return operation(fallback, ...args);
      }
    };

  return {
    description: `${primary.description} (fallback: ${fallback.description})`,
    find: guarded((source, criteria: CustomerCriteria, db: QueryOracleDatabase) => source.find(criteria, db)),
    create: guarded((source, criteria: CustomerCriteria, db: QueryOracleDatabase) =>
      source.create(criteria, db),
    ),
    ...(primary.reserve && primary.release
      ? {
          reserve: (customer: TestCustomer, db: QueryOracleDatabase) => primary.reserve!(customer, db),
          release: (customer: TestCustomer, db: QueryOracleDatabase) => primary.release!(customer, db),
        }
      : {}),
  };
}

/** node-oracledb / Oracle errors meaning "the database can't be reached", not "the statement is wrong". */
export function isDatabaseUnavailable(error: unknown): boolean {
  if (error instanceof Error && error.name === 'MissingSecretError') {
    return true;
  }
  const text = message(error);
  return /\b(NJS-50\d|NJS-51\d|ORA-12154|ORA-12170|ORA-1250\d|ORA-1251\d|ORA-12514|ORA-12541|ORA-01017)\b/.test(
    text,
  );
}

function matches(
  customer: TestCustomer & { criteria: CustomerCriteria },
  criteria: CustomerCriteria,
): boolean {
  return (
    customer.criteria.role === criteria.role &&
    criteria.products.every((product) => customer.criteria.products.includes(product)) &&
    Object.entries(criteria.attributes).every(([name, value]) => customer.criteria.attributes[name] === value)
  );
}

function key(customer: TestCustomer): string {
  return customer.number ?? customer.username;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
