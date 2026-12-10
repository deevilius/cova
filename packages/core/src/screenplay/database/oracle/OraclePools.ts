import type { OracleDatabaseDefinition } from '../../../config/schema';
import type { Resolved } from '../../../config/secrets';
import { nodeOracleDriver, type OracleDriver, type OraclePoolLike } from './OracleDriver';

export type OracleDatabaseConfig = Resolved<OracleDatabaseDefinition>;

/**
 * Lazily creates and caches one connection pool per database alias.
 * Playwright workers share one instance (worker-scoped fixture), so pools survive across tests.
 */
export class OraclePools {
  private readonly pools = new Map<string, Promise<OraclePoolLike>>();

  constructor(
    private readonly configs: Record<string, OracleDatabaseConfig>,
    private readonly driver: OracleDriver = nodeOracleDriver,
  ) {}

  aliases(): string[] {
    return Object.keys(this.configs);
  }

  config(alias: string): OracleDatabaseConfig {
    const config = this.configs[alias];
    if (!config) {
      const available = this.aliases();
      throw new Error(
        available.length === 0
          ? `No database configured in this environment, but "${alias}" was requested. Add it to "databases" in the environment definition.`
          : `Unknown database alias "${alias}". Available: ${available.join(', ')}`,
      );
    }
    return config;
  }

  pool(alias: string): Promise<OraclePoolLike> {
    let pool = this.pools.get(alias);
    if (!pool) {
      const config = this.config(alias);
      pool = this.driver.createPool({
        connectString: config.connectString,
        user: config.user,
        password: config.password,
        poolMin: config.poolMin,
        poolMax: config.poolMax,
      });
      // don't cache failed attempts, so that a later test can retry
      pool.catch(() => this.pools.delete(alias));
      this.pools.set(alias, pool);
    }
    return pool;
  }

  async close(): Promise<void> {
    const pools = [...this.pools.values()];
    this.pools.clear();
    await Promise.allSettled(pools.map(async (pool) => (await pool).close(5)));
  }
}
