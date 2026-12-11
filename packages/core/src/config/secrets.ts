import { z } from 'zod';

/**
 * Reference to a secret that is resolved from `process.env` at runtime
 * (populated from the CI secret store or from a local, git-ignored `.env.<environment>` file).
 *
 * Secrets are never stored in environment definition files.
 */
export interface SecretRef {
  readonly $secret: string;
  readonly optional?: boolean;
}

export const secretRefSchema = z
  .object({
    $secret: z
      .string()
      .regex(/^[A-Z_][A-Z0-9_]*$/, 'Secret names must be UPPER_SNAKE_CASE environment variable names'),
    optional: z.boolean().optional(),
  })
  .strict();

/**
 * A deliberately unprotected value in a field that otherwise requires a secret, e.g. the publicly
 * documented password of a demo application. Created with {@link plaintext}; always needs a reason.
 */
export interface PlaintextValue {
  readonly $plaintext: string;
  readonly reason: string;
}

export const plaintextSchema = z
  .object({
    $plaintext: z.string(),
    reason: z.string().trim().min(3, 'Explain why this value may be stored in plain text'),
  })
  .strict();

/** A plain string value or a reference to a secret. */
export const stringOrSecret = z.union([z.string(), secretRefSchema]);

/**
 * A field that must not contain a plain string, e.g. a password: `secret('…')`, or `plaintext('…', { reason })`
 * for a value that is public anyway.
 */
export const secretOnly = z.union([secretRefSchema, plaintextSchema], {
  error: () =>
    'Must be secret("VARIABLE_NAME") – passwords are never stored in environment files. ' +
    'Use plaintext(value, { reason }) only for values that are public anyway, e.g. demo credentials.',
});

/**
 * Explicitly stores a value in plain text where a secret is required, e.g.
 * `password: plaintext('password123', { reason: 'public credentials of the restful-booker demo' })`.
 * `voight doctor` lists every such value.
 */
export function plaintext(value: string, options: { reason: string }): PlaintextValue {
  return { $plaintext: value, reason: options.reason };
}

export function isPlaintext(value: unknown): value is PlaintextValue {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as PlaintextValue).$plaintext === 'string' &&
    Object.keys(value).every((key) => key === '$plaintext' || key === 'reason')
  );
}

/**
 * Declares a secret value, e.g. `password: secret('STAGING_ADMIN_PASSWORD')`.
 */
export function secret(variableName: string, options: { optional?: boolean } = {}): SecretRef {
  return options.optional ? { $secret: variableName, optional: true } : { $secret: variableName };
}

export function isSecretRef(value: unknown): value is SecretRef {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as SecretRef).$secret === 'string' &&
    Object.keys(value).every((key) => key === '$secret' || key === 'optional')
  );
}

export class MissingSecretError extends Error {
  constructor(
    public readonly variableName: string,
    public readonly path: string,
    public readonly environmentName: string,
  ) {
    super(
      `Secret "${variableName}" required by "${path}" in environment "${environmentName}" is not set. ` +
        `Provide it as an environment variable (CI secret) or in a git-ignored ".env.${environmentName}" file.`,
    );
    this.name = 'MissingSecretError';
  }
}

/** Replaces every `SecretRef` and `PlaintextValue` in `T` with `string`. */
export type Resolved<T> = T extends SecretRef | PlaintextValue
  ? string
  : T extends Array<infer U>
    ? Array<Resolved<U>>
    : T extends object
      ? { [K in keyof T]: Resolved<T[K]> }
      : T;

/**
 * Deep-copies `value`, replacing secret references with lazy getters.
 * A missing secret only fails when it is actually used, so a web test never fails
 * because a database password is absent.
 */
export function resolveSecrets<T>(
  value: T,
  environmentName: string,
  source: NodeJS.ProcessEnv = process.env,
  path = '',
): Resolved<T> {
  if (Array.isArray(value)) {
    return value.map((item, index) =>
      resolveSecrets(item, environmentName, source, `${path}[${index}]`),
    ) as Resolved<T>;
  }

  if (typeof value !== 'object' || value === null) {
    return value as Resolved<T>;
  }

  const result: Record<string, unknown> = {};

  for (const [key, item] of Object.entries(value)) {
    const itemPath = path ? `${path}.${key}` : key;

    if (isPlaintext(item)) {
      result[key] = item.$plaintext;
    } else if (isSecretRef(item)) {
      Object.defineProperty(result, key, {
        enumerable: true,
        get: () => {
          const resolved = source[item.$secret];
          if (resolved === undefined || resolved === '') {
            if (item.optional) {
              return undefined;
            }
            throw new MissingSecretError(item.$secret, itemPath, environmentName);
          }
          return resolved;
        },
      });
    } else {
      result[key] = resolveSecrets(item, environmentName, source, itemPath);
    }
  }

  return result as Resolved<T>;
}

export interface SecretUsage {
  /** Path within the environment definition, e.g. `databases.main.password`. */
  path: string;
  variable: string;
  optional: boolean;
}

/** Lists all secret references of a definition, e.g. to check which variables a CI job must provide. */
export function listSecrets(value: unknown, path = ''): SecretUsage[] {
  if (isSecretRef(value)) {
    return [{ path, variable: value.$secret, optional: Boolean(value.optional) }];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => listSecrets(item, `${path}[${index}]`));
  }
  if (typeof value === 'object' && value !== null && !isPlaintext(value)) {
    return Object.entries(value).flatMap(([key, item]) => listSecrets(item, path ? `${path}.${key}` : key));
  }
  return [];
}

export interface PlaintextUsage {
  /** Path within the environment definition, e.g. `credentials.admin.password`. */
  path: string;
  value: string;
  reason: string;
}

/** Lists all values declared with {@link plaintext}, e.g. for `voight doctor` and report redaction. */
export function listPlaintextValues(value: unknown, path = ''): PlaintextUsage[] {
  if (isPlaintext(value)) {
    return [{ path, value: value.$plaintext, reason: value.reason }];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => listPlaintextValues(item, `${path}[${index}]`));
  }
  if (typeof value === 'object' && value !== null && !isSecretRef(value)) {
    return Object.entries(value).flatMap(([key, item]) =>
      listPlaintextValues(item, path ? `${path}.${key}` : key),
    );
  }
  return [];
}
