import { z } from 'zod';

import { secretOnly, stringOrSecret } from './secrets';

export const credentialsSchema = z
  .object({
    username: stringOrSecret,
    /** Always `secret(…)`; `plaintext(…, { reason })` only for public demo credentials. */
    password: secretOnly,
  })
  .strict();

export const oracleDatabaseSchema = z
  .object({
    /** Easy Connect string (`host:port/service`) or TNS alias. */
    connectString: stringOrSecret,
    user: stringOrSecret,
    password: secretOnly,
    poolMin: z.number().int().min(0).default(0),
    poolMax: z.number().int().min(1).default(4),
    /** Guard rail: only SELECT/WITH statements are allowed and transactions are never committed. */
    readOnly: z.boolean().default(false),
    /** Statement call timeout in milliseconds. */
    callTimeout: z.number().int().positive().default(30_000),
  })
  .strict();

export const accessibilitySchema = z
  .object({
    /** Standard to check against by default. */
    standard: z
      .enum(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .default('wcag21aa'),
    /** Violations below this impact are ignored by default. */
    minImpact: z.enum(['minor', 'moderate', 'serious', 'critical']).default('minor'),
    /** CSS selectors never scanned in this environment, e.g. third-party widgets. */
    exclude: z.array(z.string()).default([]),
    /** axe rule ids skipped in this environment, e.g. known issues tracked in a ticket. */
    disableRules: z.array(z.string()).default([]),
  })
  .strict();

export const timeoutsSchema = z
  .object({
    /** Playwright test timeout (ms). */
    test: z.number().int().positive(),
    /** Playwright expect / Serenity/JS cue timeout (ms). */
    expect: z.number().int().positive(),
    /** Single action timeout, e.g. click (ms). */
    action: z.number().int().positive(),
    /** Navigation timeout (ms). */
    navigation: z.number().int().positive(),
  })
  .partial()
  .strict();

/** Environment names that mean production (`prod`, `production`, `prd`, `live`, also with a suffix like `prod-eu`). */
const productionName = /^(prod|production|prd|live)(-|$)/;

/**
 * What an AI agent may do in an environment (browser via `cova browse`):
 * - `auto` – read and interact without asking (local, dev, feature and test stages with synthetic data),
 * - `ask` – read without asking, every interaction (click, fill, …) needs a person's confirmation,
 * - `blocked` – no agent access at all. Production environments are always `blocked`.
 */
export const aiAccessLevels = ['auto', 'ask', 'blocked'] as const;
export type AiAccessLevel = (typeof aiAccessLevels)[number];

/** Environment names that suggest `ai: 'auto'`: `local`, `dev`, `feat…`/`feature…`, `test…` (also with a suffix). */
const autoName = /^(local|dev|feat|feature|test)(\d*|-[a-z0-9-]*)$/;

/**
 * The level suggested for a new environment of this name – only a default for scaffolding (`cova new env`);
 * every environment states its level explicitly, so it is visible in review.
 */
export function suggestedAiAccess(name: string): AiAccessLevel {
  if (productionName.test(name)) {
    return 'blocked';
  }
  return autoName.test(name) ? 'auto' : 'ask';
}

export const environmentSchema = z
  .object({
    /** Unique, lowercase identifier, e.g. `staging`. Used in project names (`staging-chromium`). */
    name: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]*$/, 'Use lowercase letters, digits and dashes, e.g. "staging-eu"'),
    description: z.string().optional(),
    /** Base URL of the web application under test. */
    baseUrl: z.url(),
    /** Base URL of the API under test. Defaults to `baseUrl`. */
    apiUrl: z.url().optional(),
    /** Named sets of credentials, e.g. `{ admin: {...}, customer: {...} }`. */
    credentials: z.record(z.string(), credentialsSchema).default({}),
    /** Extra HTTP headers sent by the browser and the API client. */
    headers: z.record(z.string(), stringOrSecret).default({}),
    timeouts: timeoutsSchema.default({}),
    /** Number of retries of failed tests in this environment. */
    retries: z.number().int().min(0).optional(),
    /** Tests tagged with one of these tags are not executed in this environment, e.g. `['@destructive']`. */
    excludeTags: z.array(z.string().startsWith('@')).default([]),
    /**
     * Allowlist: only tests with one of these tags run in this environment, e.g. `['@prod-safe']` for production.
     * Enforced at project level and again in a fixture, so `--grep` on the command line can't bypass it.
     */
    onlyTags: z.array(z.string().startsWith('@')).default([]),
    /** Feature flags, queried in tests via `environment.features`. */
    features: z.record(z.string(), z.boolean()).default({}),
    /** Oracle databases reachable in this environment, keyed by alias. The alias `main` is the default. */
    databases: z.record(z.string(), oracleDatabaseSchema).default({}),
    /** Default settings of accessibility checks (EnsureAccessible, Accessibility.violations). */
    accessibility: accessibilitySchema.default({
      standard: 'wcag21aa',
      minImpact: 'minor',
      exclude: [],
      disableRules: [],
    }),
    /** Any additional, project-specific values. */
    vars: z.record(z.string(), z.unknown()).default({}),
    /**
     * Production guard rails: `onlyTags` is required (e.g. `['@prod-safe']`), and all databases are read-only,
     * whatever their own setting. Required for environments named like production (`prod`, `prod-eu`, `live` …).
     */
    production: z.boolean().default(false),
    /**
     * Required: what an AI agent may do here – `auto`, `ask` or `blocked` (see {@link aiAccessLevels}).
     * Production environments must be `blocked`.
     */
    ai: z.enum(aiAccessLevels, {
      error: (issue) =>
        issue.input === undefined
          ? `Set ai: 'auto' | 'ask' | 'blocked' – what AI agents may do in this environment ` +
            `(auto: local/dev/feat/test, ask: int/abn, blocked: production)`
          : `ai must be 'auto', 'ask' or 'blocked'`,
    }),
  })
  .strict()
  .superRefine((environment, context) => {
    if (environment.production && environment.ai !== 'blocked') {
      context.addIssue({
        code: 'custom',
        path: ['ai'],
        message: `Production environments are off-limits for AI agents: set ai: 'blocked'`,
      });
    }
    if (environment.production && environment.onlyTags.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['onlyTags'],
        message: 'Production environments must restrict the tests that run, e.g. onlyTags: ["@prod-safe"]',
      });
    }
    if (!environment.production && productionName.test(environment.name)) {
      context.addIssue({
        code: 'custom',
        path: ['production'],
        message: `"${environment.name}" looks like a production environment: set production: true (and onlyTags, e.g. ["@prod-safe"]) so the production guard rails apply`,
      });
    }
  })
  .transform((environment) =>
    environment.production
      ? {
          ...environment,
          databases: Object.fromEntries(
            Object.entries(environment.databases).map(([alias, database]) => [
              alias,
              { ...database, readOnly: true },
            ]),
          ),
        }
      : environment,
  );

export type EnvironmentInput = z.input<typeof environmentSchema>;
export type EnvironmentDefinition = z.output<typeof environmentSchema>;
export type OracleDatabaseDefinition = z.output<typeof oracleDatabaseSchema>;
export type CredentialsDefinition = z.output<typeof credentialsSchema>;
