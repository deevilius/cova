import {
  OracleBind,
  type OracleBinds,
  type OracleQueryResult,
  type QueryOracleDatabase,
  readCursor,
  type ResolvedEnvironment,
} from '@comdirect-qa/cova-core';

import type { CustomerCriteria, TestCustomer } from './model';
import { type CustomerSource, StaticCustomerSource, withFallback } from './sources';

/** One call of a stored procedure: the PL/SQL block, its binds and how to read the result. */
export interface ProcedureCall<Args extends unknown[], Result> {
  /** PL/SQL block, e.g. `BEGIN test_data.find_customer(:role, :customers); END;` */
  readonly sql: string;
  readonly binds: (...args: Args) => OracleBinds;
  /** Reads the result; may read REF CURSORs with `readCursor(result.outBinds, name)`. */
  readonly result: (result: OracleQueryResult, ...args: Args) => Result | Promise<Result>;
}

/**
 * The test data procedures of the comdirect test environments: how COVA searches, creates and reserves customers.
 * Reservation is optional – without it, tests that change data get a newly created customer.
 */
export interface CustomerProcedures {
  /** Alias of the database in the environment's `databases`, e.g. `testdata`. */
  readonly database: string;
  readonly find: ProcedureCall<[CustomerCriteria, ResolvedEnvironment], TestCustomer | undefined>;
  readonly create: ProcedureCall<[CustomerCriteria, ResolvedEnvironment], TestCustomer>;
  readonly reserve?: ProcedureCall<[TestCustomer], boolean>;
  readonly release?: ProcedureCall<[TestCustomer], void>;
}

/** Calls the test data procedures through the database ability of the actor `TestDataManager`. */
export class StoredProcedureCustomerSource implements CustomerSource {
  readonly description: string;
  readonly reserve?: CustomerSource['reserve'];
  readonly release?: CustomerSource['release'];

  constructor(
    private readonly procedures: CustomerProcedures,
    private readonly env: ResolvedEnvironment,
  ) {
    this.description = `test data procedures on database "${procedures.database}"`;
    const { reserve, release } = procedures;
    if (reserve && release) {
      this.reserve = (customer, db) => this.call(db, reserve, customer);
      this.release = (customer, db) => this.call(db, release, customer);
    }
  }

  find(criteria: CustomerCriteria, db: QueryOracleDatabase): Promise<TestCustomer | undefined> {
    return this.call(db, this.procedures.find, criteria, this.env);
  }

  create(criteria: CustomerCriteria, db: QueryOracleDatabase): Promise<TestCustomer> {
    return this.call(db, this.procedures.create, criteria, this.env);
  }

  private async call<Args extends unknown[], Result>(
    db: QueryOracleDatabase,
    procedure: ProcedureCall<Args, Result>,
    ...args: Args
  ): Promise<Result> {
    const result = await db.execute(procedure.sql, procedure.binds(...args), this.procedures.database);
    return procedure.result(result, ...args);
  }
}

/**
 * Placeholder for the real test data procedures.
 *
 * TODO(work PC): replace names, parameters and result columns with those of the existing test data procedures
 * (search, create, and – if there is one – reserve/release). Until then no environment configures the `testdata`
 * database, so the fixed customers are used.
 */
export const comdirectCustomerProcedures: CustomerProcedures = {
  database: 'testdata',
  find: {
    sql: 'BEGIN test_data_pkg.find_customer(:role, :products, :customers); END;',
    binds: (criteria) => ({
      role: criteria.role,
      products: criteria.products.join(','),
      customers: { dir: OracleBind.OUT, type: OracleBind.CURSOR },
    }),
    result: async (result, criteria, env) => {
      const [row] = await readCursor(result.outBinds, 'customers');
      return row ? customerFrom(row, criteria, env) : undefined;
    },
  },
  create: {
    sql: 'BEGIN test_data_pkg.create_customer(:role, :products, :customers); END;',
    binds: (criteria) => ({
      role: criteria.role,
      products: criteria.products.join(','),
      customers: { dir: OracleBind.OUT, type: OracleBind.CURSOR },
    }),
    result: async (result, criteria, env) => {
      const [row] = await readCursor(result.outBinds, 'customers');
      if (!row) {
        throw new Error(`test_data_pkg.create_customer created no ${criteria.role}`);
      }
      return customerFrom(row, criteria, env);
    },
  },
};

/**
 * Maps a result row (upper-case column names) to a customer. Without a password column, the password of the fixed
 * customer of the same role is used (test customers of a stage often share one).
 */
function customerFrom(
  row: Record<string, unknown>,
  criteria: CustomerCriteria,
  env: ResolvedEnvironment,
): TestCustomer {
  const { CUSTOMER_NUMBER, USERNAME, PASSWORD, ...attributes } = row;
  return {
    number: String(CUSTOMER_NUMBER),
    username: String(USERNAME ?? CUSTOMER_NUMBER),
    password: PASSWORD === undefined || PASSWORD === null ? sharedPassword(criteria, env) : String(PASSWORD),
    attributes: Object.fromEntries(
      Object.entries(attributes).filter(([, value]) =>
        ['string', 'number', 'boolean'].includes(typeof value),
      ),
    ) as TestCustomer['attributes'],
  };
}

function sharedPassword(criteria: CustomerCriteria, env: ResolvedEnvironment): string {
  const credentials = env.credentials[criteria.role];
  if (!credentials) {
    throw new Error(
      `The test data procedures return no password and environment "${env.name}" has no ${criteria.role}`,
    );
  }
  return credentials.password;
}

/**
 * The customer source of an environment:
 * - production, or no test data database configured → the fixed customers (`TEST_CUSTOMER_USERNAME` …),
 * - otherwise the test data procedures, falling back to the fixed customers while the database can't be reached.
 *
 * Customers are never created in production: its databases are read-only, and it always uses the fixed customers.
 */
export function customerSourceFor(env: ResolvedEnvironment, procedures?: CustomerProcedures): CustomerSource {
  const fixed = new StaticCustomerSource(env);
  if (env.production || !procedures || !env.databases[procedures.database]) {
    return fixed;
  }
  return withFallback(new StoredProcedureCustomerSource(procedures, env), fixed);
}
