/**
 * Minimal subset of the `oracledb` API used by Voight. Allows plugging in a fake driver in unit tests.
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

/** The real driver: `node-oracledb` in Thin mode (no Oracle Instant Client required). */
export const nodeOracleDriver: OracleDriver = {
  async createPool(attributes) {
    // Loaded lazily, so projects that never touch a database don't pay for it.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const oracledb = require('oracledb') as typeof import('oracledb');
    return (await oracledb.createPool({
      ...attributes,
      poolIncrement: attributes.poolIncrement ?? 1,
    })) as unknown as OraclePoolLike;
  },
};

export const OUT_FORMAT_OBJECT = 4002; // oracledb.OUT_FORMAT_OBJECT
