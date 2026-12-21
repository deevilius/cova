/**
 * Minimal subset of the `oracledb` API used by COVA. Allows plugging in a fake driver in unit tests.
 */
export type OracleBinds = Record<string, unknown> | unknown[];

export interface OracleExecuteResult {
  rows?: Array<Record<string, unknown>>;
  rowsAffected?: number;
  outBinds?: unknown;
  metaData?: Array<{ name: string }>;
}

export interface OracleConnectionLike {
  callTimeout?: number;
  execute(sql: string, binds: OracleBinds, options: Record<string, unknown>): Promise<OracleExecuteResult>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  close(): Promise<void>;
}

export interface OraclePoolLike {
  getConnection(): Promise<OracleConnectionLike>;
  close(drainTime?: number): Promise<void>;
}

export interface OraclePoolAttributes {
  connectString: string;
  user: string;
  password: string;
  poolMin: number;
  poolMax: number;
  poolIncrement?: number;
}

export interface OracleDriver {
  createPool(attributes: OraclePoolAttributes): Promise<OraclePoolLike>;
}

/** Thrown when a test uses a database but the project has not installed the Oracle driver. */
export class OracleDriverMissingError extends Error {
  constructor() {
    super(
      'The Oracle driver "oracledb" is not installed. It is an optional dependency of cova-core: add it to the ' +
        'project that queries a database, e.g. "npm install oracledb -w projects/<project>" ' +
        '(comdirect projects get it through @comdirect-qa/cova-comdirect).',
    );
    this.name = 'OracleDriverMissingError';
  }
}

/** Loads `oracledb`, or says how to install it. `load` is replaceable for unit tests. */
export function loadOracledb(load: (name: string) => unknown = require): typeof import('oracledb') {
  try {
    return load('oracledb') as typeof import('oracledb');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'MODULE_NOT_FOUND') {
      throw new OracleDriverMissingError();
    }
    throw error;
  }
}

/**
 * The real driver: `node-oracledb` in Thin mode (no Oracle Instant Client required). `oracledb` is an optional peer
 * dependency, loaded on the first query, so projects that never touch a database neither install nor load it.
 */
export const nodeOracleDriver: OracleDriver = {
  async createPool(attributes) {
    const oracledb = loadOracledb();
    return (await oracledb.createPool({
      ...attributes,
      poolIncrement: attributes.poolIncrement ?? 1,
    })) as unknown as OraclePoolLike;
  },
};

export const OUT_FORMAT_OBJECT = 4002; // oracledb.OUT_FORMAT_OBJECT

/**
 * node-oracledb constants for binds of stored procedures, e.g. `{ dir: OracleBind.OUT, type: OracleBind.CURSOR }`.
 * Copied here so callers don't need to load `oracledb` themselves.
 */
export const OracleBind = {
  IN: 3001, // oracledb.BIND_IN
  INOUT: 3002, // oracledb.BIND_INOUT
  OUT: 3003, // oracledb.BIND_OUT
  STRING: 2001, // oracledb.DB_TYPE_VARCHAR
  NUMBER: 2010, // oracledb.DB_TYPE_NUMBER
  CURSOR: 2021, // oracledb.DB_TYPE_CURSOR
} as const;

/** A REF CURSOR returned in `outBinds` (node-oracledb `ResultSet`). */
export interface OracleCursorLike {
  getRows(numRows?: number): Promise<Array<Record<string, unknown>>>;
  close(): Promise<void>;
}

/** Reads all rows of a REF CURSOR out bind and closes it, e.g. `await readCursor(result.outBinds, 'customers')`. */
export async function readCursor(outBinds: unknown, name: string): Promise<Array<Record<string, unknown>>> {
  const cursor = (outBinds as Record<string, unknown> | undefined)?.[name] as OracleCursorLike | undefined;
  if (!cursor || typeof cursor.getRows !== 'function') {
    throw new Error(`Out bind "${name}" is not a REF CURSOR`);
  }
  try {
    return await cursor.getRows();
  } finally {
    await cursor.close();
  }
}
