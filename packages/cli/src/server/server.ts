import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { handleApi, sendJson, type StudioServices } from './api.js';
import { EventHub } from './events.js';
import {
  checkRequest,
  createSessionToken,
  SECURITY_HEADERS,
  sessionCookie,
  TOKEN_PARAMETER,
} from './security.js';

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** A running COVA Studio server. */
export interface StudioServer {
  /** `http://127.0.0.1:<port>` */
  url: string;
  /** The one-time URL that signs the browser in – print and open this one, never share it. */
  loginUrl: string;
  /** Pushes events to every open page. */
  hub: EventHub;
  close(): Promise<void>;
}

export interface StudioServerOptions {
  /** The built single-page app (`index.html` and `assets/`). */
  root: string;
  /** The services, or a factory that gets the event hub to publish live events with. */
  services: StudioServices | ((hub: EventHub) => StudioServices);
  /** Fixed port, for tests; default: a free one. */
  port?: number;
  /** Fixed token, for tests; default: a random one. */
  token?: string;
}

/**
 * The file for a URL path of the single-page app: an existing file below `root`, else `index.html` for client-side
 * routes (`/results`). `undefined` for paths that leave `root` or name a missing asset.
 */
export function resolveAppFile(root: string, urlPath: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return undefined;
  }
  const base = path.resolve(root);
  const requested = path.resolve(base, `.${decoded}`);
  if (requested !== base && !requested.startsWith(base + path.sep)) {
    return undefined;
  }
  if (fs.existsSync(requested) && fs.statSync(requested).isFile()) {
    return requested;
  }
  // a missing file with an extension (a stale asset) is a 404, not the app
  return path.extname(decoded) ? undefined : path.join(base, 'index.html');
}

/** Starts the local server of COVA Studio on 127.0.0.1. */
export async function startStudioServer(options: StudioServerOptions): Promise<StudioServer> {
  const token = options.token ?? createSessionToken();
  const hub = new EventHub();
  const services = typeof options.services === 'function' ? options.services(hub) : options.services;
  let port = options.port ?? 0;

  const server = http.createServer((request, response) => {
    void respond(request, response).catch((error: unknown) => {
      if (!response.headersSent) {
        sendJson(response, 500, { error: (error as Error).message }, SECURITY_HEADERS);
      } else {
        response.end();
      }
    });
  });

  async function respond(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const verdict = checkRequest(
      {
        method: request.method ?? 'GET',
        url: request.url ?? '/',
        host: request.headers.host,
        origin: request.headers.origin,
        cookie: request.headers.cookie,
      },
      { port, token },
    );
    if (verdict.action === 'reject') {
      sendJson(response, verdict.status, { error: verdict.reason }, SECURITY_HEADERS);
      return;
    }
    if (verdict.action === 'login') {
      response.writeHead(303, {
        ...SECURITY_HEADERS,
        'Set-Cookie': sessionCookie(token),
        Location: verdict.location,
        'Cache-Control': 'no-store',
      });
      response.end();
      return;
    }

    const { pathname } = new URL(request.url ?? '/', 'http://local');
    if (pathname.startsWith('/api/')) {
      if (!(await handleApi(request, response, { services, hub, headers: SECURITY_HEADERS }))) {
        sendJson(response, 404, { error: `No API at ${pathname}.` }, SECURITY_HEADERS);
      }
      return;
    }

    const file = resolveAppFile(options.root, pathname);
    if (!file || !fs.existsSync(file)) {
      sendJson(response, 404, { error: 'Not found.' }, SECURITY_HEADERS);
      return;
    }
    const isAsset = pathname.startsWith('/assets/');
    response.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': contentTypes[path.extname(file)] ?? 'application/octet-stream',
      // Vite fingerprints the assets; index.html must always be fresh
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-store',
    });
    fs.createReadStream(file).pipe(response);
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  port = (server.address() as { port: number }).port;
  const url = `http://127.0.0.1:${port}`;

  return {
    url,
    loginUrl: `${url}/?${TOKEN_PARAMETER}=${token}`,
    hub,
    close: () =>
      new Promise<void>((resolve) => {
        hub.close();
        services.dispose?.();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
