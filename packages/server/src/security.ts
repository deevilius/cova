import { randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Name of the cookie that carries the session token of COVA Studio. Browsers share cookies between all ports of a
 * host, so the port is part of the name – two workspaces open at once don't sign each other out.
 */
export function cookieName(port: number): string {
  return `cova_session_${port}`;
}

/** Query parameter of the one-time login URL the CLI opens in the browser. */
export const TOKEN_PARAMETER = 'token';

/** A random token for one start of the server: 32 bytes, URL-safe. */
export function createSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** What the server needs to know about a request to decide whether to serve it. */
export interface RequestFacts {
  method: string;
  url: string;
  host?: string;
  origin?: string;
  cookie?: string;
}

/**
 * What to do with a request:
 * - `serve`: it comes from the app's own page;
 * - `login`: the one-time URL with the right token – set the cookie and redirect to the path without the token;
 * - `reject`: refuse with the status and say why.
 */
export type Verdict =
  | { action: 'serve' }
  | { action: 'login'; location: string }
  | { action: 'reject'; status: number; reason: string };

/** The `Host` headers that name this server – only loopback names, never a foreign host (DNS rebinding). */
export function allowedHosts(port: number): string[] {
  return [`127.0.0.1:${port}`, `localhost:${port}`];
}

/** Reads one cookie from a `Cookie` header. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) {
      return value.join('=');
    }
  }
  return undefined;
}

/** Compares two tokens in constant time. */
export function sameToken(given: string | undefined, expected: string): boolean {
  if (!given) {
    return false;
  }
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Decides whether the local server serves a request. Every request must name the server itself as host; a request
 * with an `Origin` (fetch, form posts) must come from the server's own origin; everything but the login URL needs
 * the session cookie. Static files of the app are served without the cookie only so the page can load – the API is
 * never served without it.
 */
export function checkRequest(request: RequestFacts, server: { port: number; token: string }): Verdict {
  const hosts = allowedHosts(server.port);
  if (!request.host || !hosts.includes(request.host.toLowerCase())) {
    return { action: 'reject', status: 421, reason: 'Unknown host.' };
  }
  if (request.origin !== undefined && !hosts.some((host) => request.origin === `http://${host}`)) {
    return { action: 'reject', status: 403, reason: 'Cross-origin requests are not allowed.' };
  }

  const url = new URL(request.url, `http://${request.host}`);
  const offered = url.searchParams.get(TOKEN_PARAMETER);
  if (offered !== null) {
    if (request.method !== 'GET' || !sameToken(offered, server.token)) {
      return { action: 'reject', status: 403, reason: 'Invalid or expired link. Start "cova app" again.' };
    }
    url.searchParams.delete(TOKEN_PARAMETER);
    return { action: 'login', location: `${url.pathname}${url.search}` };
  }

  const authenticated = sameToken(readCookie(request.cookie, cookieName(server.port)), server.token);
  if (url.pathname.startsWith('/api/') && !authenticated) {
    return { action: 'reject', status: 401, reason: 'Not signed in. Open the link "cova app" printed.' };
  }
  if (!url.pathname.startsWith('/api/') && !authenticated && request.method !== 'GET') {
    return { action: 'reject', status: 401, reason: 'Not signed in.' };
  }
  return { action: 'serve' };
}

/** The `Set-Cookie` header of the session: only for this server, not readable by scripts, never sent cross-site. */
export function sessionCookie(token: string, port: number): string {
  return `${cookieName(port)}=${token}; HttpOnly; SameSite=Strict; Path=/`;
}

/** Headers every response carries: no framing, no sniffing, no referrer, only the app's own resources. */
export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy':
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
