import { existsSync } from 'node:fs';

import { IntegrationError } from './errors.js';

export type Fetch = typeof fetch;

/** Default time a service gets to answer one request. */
export const DEFAULT_TIMEOUT_MS = 30_000;

const MASK = '***';

/** Query parameters and JSON fields whose values are secrets. */
const SECRET_NAMES = 'token|access_token|api_key|apikey|password|passwd|secret|client_secret|sig|signature';

/**
 * Removes secrets from a text before it is shown or logged: the given secret values, `Authorization` values
 * (`Bearer …`, `Basic …`), user info in URLs (`https://user:pass@host`), secret query parameters and JSON fields
 * (`token=…`, `"client_secret": "…"`) and Octane session cookies.
 */
export function redact(text: string, secrets: readonly (string | undefined)[] = []): string {
  let result = text;
  for (const secret of secrets) {
    // very short values would mask ordinary words
    if (secret && secret.length >= 4) {
      result = result.split(secret).join(MASK);
    }
  }
  return result
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g, `$1 ${MASK}`)
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, `$1${MASK}@`)
    .replace(new RegExp(`([?&](?:${SECRET_NAMES})=)[^&\\s#]+`, 'gi'), `$1${MASK}`)
    .replace(new RegExp(`("(?:${SECRET_NAMES})"\\s*:\\s*)"[^"]*"`, 'gi'), `$1"${MASK}"`)
    .replace(/\b(LWSSO_COOKIE_KEY|OCTANE_USER|JSESSIONID)=[^;\s]+/g, `$1=${MASK}`);
}

/** How Node reaches a host: proxy and company CA, read from the environment. */
export interface NetworkSettings {
  /** Proxy that applies to the URL (`HTTPS_PROXY` / `HTTP_PROXY`, minus `NO_PROXY`), credentials removed. */
  proxy?: string;
  /**
   * Node's `fetch` only uses the proxy variables with `NODE_USE_ENV_PROXY=1` (or `--use-env-proxy`); false means a
   * configured proxy is ignored.
   */
  proxyActive: boolean;
  /** `NODE_EXTRA_CA_CERTS`: the company CA file Node trusts in addition to its own list. */
  caFile?: string;
  /** False when `NODE_EXTRA_CA_CERTS` names a file that does not exist. */
  caFileExists: boolean;
}

function variable(env: NodeJS.ProcessEnv, name: string): string | undefined {
  return (env[name] ?? env[name.toLowerCase()])?.trim() || undefined;
}

/** True when `NO_PROXY` (comma or space separated: `*`, hosts, `.suffix`, `host:port`) excludes the URL. */
export function bypassesProxy(url: URL, noProxy: string | undefined): boolean {
  if (!noProxy) {
    return false;
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  return noProxy
    .split(/[\s,]+/)
    .filter(Boolean)
    .some((rawEntry) => {
      const entry = rawEntry.toLowerCase();
      if (entry === '*') {
        return true;
      }
      const [entryHost, entryPort] = entry.replace(/^\*/, '').split(/:(?=\d+$)/);
      if (entryPort && entryPort !== port) {
        return false;
      }
      const bare = entryHost.replace(/^\./, '');
      return host === bare || host.endsWith(`.${bare}`);
    });
}

/** The proxy and CA settings that apply to `url`. */
export function networkSettings(url: string, env: NodeJS.ProcessEnv = process.env): NetworkSettings {
  const target = new URL(url);
  const configured =
    target.protocol === 'https:'
      ? (variable(env, 'HTTPS_PROXY') ?? variable(env, 'HTTP_PROXY'))
      : variable(env, 'HTTP_PROXY');
  const proxy =
    configured && !bypassesProxy(target, variable(env, 'NO_PROXY')) ? redact(configured) : undefined;
  const caFile = env.NODE_EXTRA_CA_CERTS?.trim() || undefined;
  return {
    proxy,
    proxyActive: env.NODE_USE_ENV_PROXY === '1' || /--use-env-proxy\b/.test(env.NODE_OPTIONS ?? ''),
    caFile,
    caFileExists: caFile ? existsSync(caFile) : true,
  };
}

/** A line for `HttpClient` logs, already redacted. */
export type Log = (line: string) => void;

export interface HttpOptions {
  /** Service name in messages: `Jira`, `Octane`, `Jenkins`, `Confluence`. */
  service: string;
  /** Base URL without trailing slash. */
  baseUrl: string;
  /** Headers of every request, e.g. `Authorization`; evaluated per request. */
  headers?: () => Record<string, string>;
  /** Values that must never appear in a message or log line (tokens, client secrets). */
  secrets?: readonly (string | undefined)[];
  /** What to tell the user per HTTP status, e.g. `{ 401: 'check JIRA_TOKEN' }`. */
  hints?: Record<number, string>;
  /** Time per request, default {@link DEFAULT_TIMEOUT_MS}. */
  timeoutMs?: number;
  fetchImpl?: Fetch;
  env?: NodeJS.ProcessEnv;
  /** Receives one redacted line per request (`GET https://… → 200 (35 ms)`). */
  log?: Log;
}

export interface RequestOptions {
  body?: unknown;
  /** Content type of a string body; objects are sent as JSON. */
  contentType?: string;
  accept?: string;
  /** Extra headers of this request. */
  headers?: Record<string, string>;
  /** Names the request in error messages, e.g. `Jira issue QA-1`. */
  what?: string;
}

/**
 * HTTP for the integration clients: timeouts, error messages a tester can act on (proxy, company CA, token, permission)
 * and redaction of tokens in every message and log line.
 */
export class HttpClient {
  private readonly fetchImpl: Fetch;
  readonly timeoutMs: number;

  constructor(private readonly options: HttpOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  get baseUrl(): string {
    return this.options.baseUrl;
  }

  /** Removes the client's secrets (and the generic ones of {@link redact}) from a text. */
  redact(text: string): string {
    return redact(text, this.options.secrets);
  }

  /** `path` is relative to the base URL (`/rest/api/…`) or an absolute URL. */
  url(path: string): string {
    return /^https?:/i.test(path) ? path : `${this.options.baseUrl}${path}`;
  }

  async json<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.send(method, path, { accept: 'application/json', ...options });
    const text = await response.text();
    if (!text) {
      return {} as T;
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw this.error(
        `${options.what ?? this.options.service}: the answer is not JSON – a proxy or login page may be in between.`,
      );
    }
  }

  async bytes(method: string, path: string, options: RequestOptions = {}): Promise<Buffer> {
    const response = await this.send(method, path, { accept: '*/*', ...options });
    return Buffer.from(await response.arrayBuffer());
  }

  /** Sends the request and returns the answer when its status is 2xx; throws an {@link IntegrationError} otherwise. */
  async send(method: string, path: string, options: RequestOptions = {}): Promise<Response> {
    const url = this.url(path);
    const what = options.what ?? this.options.service;
    const isJson = options.body !== undefined && typeof options.body !== 'string';
    const started = Date.now();
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: {
          ...this.options.headers?.(),
          ...(options.accept ? { Accept: options.accept } : {}),
          ...(options.body === undefined
            ? {}
            : { 'Content-Type': options.contentType ?? (isJson ? 'application/json' : 'text/plain') }),
          ...options.headers,
        },
        body:
          options.body === undefined
            ? undefined
            : isJson
              ? JSON.stringify(options.body)
              : String(options.body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      this.options.log?.(this.redact(`${method} ${url} → failed (${Date.now() - started} ms)`));
      throw this.unreachable(url, error);
    }
    this.options.log?.(this.redact(`${method} ${url} → ${response.status} (${Date.now() - started} ms)`));
    if (!response.ok) {
      throw this.error(await this.describe(response, what), response.status);
    }
    return response;
  }

  error(message: string, status?: number): IntegrationError {
    return new IntegrationError(this.redact(message), this.options.service, status);
  }

  private unreachable(url: string, error: unknown): IntegrationError {
    const name = (error as { name?: string }).name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      return this.error(
        `${this.options.service} did not answer within ${Math.round(this.timeoutMs / 1000)} s (${this.options.baseUrl}).`,
      );
    }
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    const detail = cause?.code ?? cause?.message ?? (error as Error).message;
    const network = networkSettings(url, this.options.env);
    const hints: string[] = [];
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/i.test(String(detail))) {
      hints.push(
        network.caFile
          ? network.caFileExists
            ? `the server certificate is not trusted although NODE_EXTRA_CA_CERTS=${network.caFile} is set – check that this file holds the company CA.`
            : `NODE_EXTRA_CA_CERTS points to ${network.caFile}, which does not exist.`
          : 'the server certificate is not trusted: point NODE_EXTRA_CA_CERTS to the company CA file.',
      );
    }
    if (network.proxy && !network.proxyActive) {
      hints.push(
        `a proxy is configured (${network.proxy}), but Node only uses it with NODE_USE_ENV_PROXY=1 – set it and start again.`,
      );
    } else if (!network.proxy && hints.length === 0) {
      hints.push('check the URL and the VPN; behind a proxy set HTTPS_PROXY and NODE_USE_ENV_PROXY=1.');
    } else if (hints.length === 0) {
      hints.push(`check the URL, the VPN and the proxy ${network.proxy}.`);
    }
    return this.error(`Cannot reach ${this.options.baseUrl} (${detail}): ${hints.join(' ')}`);
  }

  private async describe(response: Response, what: string): Promise<string> {
    const hints: Record<number, string> = {
      403: 'your user may not do this – ask for the permission.',
      404: 'not found – check the id or name; you may also lack the permission to see it.',
      407: 'the proxy wants a login – put the proxy credentials into HTTPS_PROXY (http://user:pass@proxy:port).',
      ...this.options.hints,
    };
    let message = '';
    try {
      const text = await response.text();
      try {
        const body = JSON.parse(text) as {
          message?: string;
          description?: string;
          errorMessages?: string[];
          errors?: Record<string, string> | { title?: string; description?: string }[];
          description_translated?: string;
        };
        const errors = Array.isArray(body.errors)
          ? body.errors.map((error) => error.description ?? error.title).filter(Boolean)
          : Object.values(body.errors ?? {});
        message = [
          body.message,
          body.description_translated ?? body.description,
          ...(body.errorMessages ?? []),
          ...errors,
        ]
          .filter(Boolean)
          .join('; ');
      } catch {
        // not JSON (e.g. a login page from a proxy): show nothing of it
      }
    } catch {
      // body could not be read
    }
    const hint = hints[response.status];
    return `${what}: HTTP ${response.status}${message ? ` – ${message}` : ''}${hint ? ` – ${hint}` : ''}`;
  }
}

/** Removes a trailing slash and checks that `raw` is an http(s) URL. */
export function baseUrlOf(raw: string, variableName: string, service: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new IntegrationError(
      `${variableName} "${raw}" is not a URL (e.g. https://host.example.com).`,
      service,
    );
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new IntegrationError(`${variableName} must start with https:// (got "${url.protocol}").`, service);
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}
