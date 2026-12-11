/**
 * Redaction of sensitive data (passwords, PINs, TANs, tokens, session cookies) in report artifacts.
 * Pure functions, used by {@link RedactingHtmlReporter}.
 */

export const REDACTED = '***';

/** Keys whose values are always redacted, matched case-insensitively against the whole key. */
export const DEFAULT_SENSITIVE_KEYS: RegExp[] = [
  /pass(word|wort|wd)?$/i,
  /^pwd$/i,
  /pin$/i,
  /^(m|push|photo|sms)?tan$/i,
  /secret/i,
  /token/i,
  /api[-_]?key/i,
  /^authorization$/i,
  /^proxy-authorization$/i,
  /^cookie$/i,
  /^set-cookie$/i,
  /^x-api-key$/i,
  /session[-_]?id/i,
];

/** HTTP headers whose values are redacted in header blocks ("Name: value" lines). */
export const DEFAULT_SENSITIVE_HEADERS = [
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
];

export interface RedactionOptions {
  /** Additional key patterns to redact, e.g. `[/kontonummer/i]`. */
  keys?: Array<RegExp | string>;
  /** Literal values to redact wherever they appear, e.g. the resolved secrets of the environment. */
  values?: string[];
}

export interface Redactor {
  (value: unknown): unknown;
}

export function createRedactor(options: RedactionOptions = {}): Redactor {
  const keyPatterns = [
    ...DEFAULT_SENSITIVE_KEYS,
    ...(options.keys ?? []).map((key) => (typeof key === 'string' ? new RegExp(key, 'i') : key)),
  ];
  // longest first, so that a secret containing another secret is fully replaced
  const values = [...new Set((options.values ?? []).filter((value) => value.length >= 4))].sort(
    (a, b) => b.length - a.length,
  );

  const isSensitiveKey = (key: string) => keyPatterns.some((pattern) => pattern.test(key));

  const redactString = (text: string): string => {
    let result = text;
    for (const value of values) {
      result = result.split(value).join(REDACTED);
    }
    return redactPatterns(redactEmbedded(result));
  };

  // credentials recognisable by their shape, wherever they appear in free text – e.g. tokens
  // obtained at runtime (OAuth2) that are not among the configured secret values
  const redactPatterns = (text: string): string =>
    text
      .replace(AUTH_SCHEME, (_, scheme: string) => `${scheme} ${REDACTED}`)
      .replace(JWT, REDACTED)
      .replace(NAME_VALUE_PAIR, (match, prefix: string, name: string, value: string) =>
        value !== '' && value !== REDACTED && isSensitiveKey(safeDecode(name))
          ? `${prefix}${name}=${REDACTED}`
          : match,
      );

  // JSON or form bodies and header blocks stored as strings, e.g. in HTTP request/response artifacts
  const redactEmbedded = (text: string): string => {
    const trimmed = text.trim();
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      try {
        return JSON.stringify(redact(JSON.parse(trimmed)));
      } catch {
        // not JSON after all
      }
    }
    if (/^[^\s=&]+=[^\s&]*(&[^\s=&]+=[^\s&]*)+$/.test(trimmed) || /^[^\s=&]+=[^\s&]*$/.test(trimmed)) {
      return trimmed
        .split('&')
        .map((pair) => {
          const [name] = pair.split('=', 1);
          return isSensitiveKey(safeDecode(name)) ? `${name}=${REDACTED}` : pair;
        })
        .join('&');
    }
    if (/^[\w-]+:\s/m.test(text)) {
      return text.replace(/^([\w-]+):[ \t]*(.*)$/gm, (line, name: string) =>
        DEFAULT_SENSITIVE_HEADERS.includes(name.toLowerCase()) || isSensitiveKey(name)
          ? `${name}: ${REDACTED}`
          : line,
      );
    }
    return text;
  };

  const redact = (value: unknown): unknown => {
    if (typeof value === 'string') {
      return redactString(value);
    }
    if (Array.isArray(value)) {
      return value.map(redact);
    }
    if (typeof value === 'object' && value !== null) {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          !isSensitiveKey(key)
            ? redact(item)
            : isPrimitive(item)
              ? REDACTED
              : Array.isArray(item) && item.every(isPrimitive)
                ? item.map(() => REDACTED) // e.g. several Set-Cookie headers
                : redact(item),
        ]),
      );
    }
    return value;
  };

  return redact;
}

/** `Bearer <token>`, `Basic <credentials>` and similar authorization schemes. */
const AUTH_SCHEME = /\b(Bearer|Basic|Digest|Negotiate|Token)\s+(?!\*\*\*)[A-Za-z0-9\-._~+/]+=*/g;

/** JSON Web Tokens (header.payload.signature, base64url-encoded). */
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;

/** `name=value` pairs in URLs, query strings and log lines, e.g. `?access_token=…&password=…`. */
const NAME_VALUE_PAIR = /(^|[?&;\s])([^\s=&?#;"']+)=([^&#\s;"']*)/g;

function isPrimitive(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
