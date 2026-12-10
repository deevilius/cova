import type { CollectsArtifacts } from '@serenity-js/core';
import { JSONData, Name } from '@serenity-js/core/model';

import type { OracleBinds } from './OracleDriver';
import type { OracleQueryResult } from './QueryOracleDatabase';

const MAX_REPORTED_ROWS = 20;
const SENSITIVE_BIND = /pass|pwd|secret|token|key/i;

export function maskBinds(binds: OracleBinds): unknown {
  if (Array.isArray(binds)) {
    return binds;
  }
  return Object.fromEntries(
    Object.entries(binds).map(([name, value]) => [name, SENSITIVE_BIND.test(name) ? '***' : value]),
  );
}

/** Attaches the statement, its (masked) binds and a truncated result to the Serenity/JS report. */
export function reportStatement(
  actor: CollectsArtifacts,
  binds: OracleBinds,
  result: OracleQueryResult,
): void {
  actor.collect(
    JSONData.fromJSON(
      JSON.parse(
        JSON.stringify({
          database: result.alias,
          sql: result.sql.trim(),
          binds: maskBinds(binds),
          durationMs: result.durationMs,
          rowsAffected: result.rowsAffected,
          rowCount: result.rows.length,
          rows: result.rows.slice(0, MAX_REPORTED_ROWS),
          truncated: result.rows.length > MAX_REPORTED_ROWS,
        }),
      ),
    ),
    new Name(`SQL (${result.alias})`),
  );
}
