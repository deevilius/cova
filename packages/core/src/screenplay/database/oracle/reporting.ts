import type { CollectsArtifacts } from '@serenity-js/core';
import { JSONData, Name } from '@serenity-js/core/model';

import { createRedactor } from '../../../reporting/redact';
import type { OracleBinds } from './OracleDriver';
import type { OracleQueryResult } from './QueryOracleDatabase';

const MAX_REPORTED_ROWS = 20;

// the report-wide sensitive keys (passwords, PINs, TANs, tokens, …) plus typical PL/SQL bind names (p_pwd, p_key)
const redactBinds = createRedactor({ keys: [/pass/i, /pwd/i, /key$/i] });

/** Masks binds with sensitive names, e.g. `:password`, `:p_pin`, `:apiToken`. Positional binds are kept. */
export function maskBinds(binds: OracleBinds): unknown {
  if (Array.isArray(binds)) {
    return binds;
  }
  return redactBinds(binds);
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
