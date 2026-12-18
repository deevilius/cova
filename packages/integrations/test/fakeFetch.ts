import { vi } from 'vitest';

import type { Fetch } from '../src/index.js';

export interface Reply {
  status?: number;
  /** Objects are sent as JSON, strings as they are, Buffers as bytes. */
  body?: unknown;
  headers?: Record<string, string | string[]>;
}

export interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

type Route = Reply | Error | ((call: Call) => Reply | Error);

/**
 * A fetch that answers from a table of `METHOD url` → reply (synthetic, recorded-shape answers – never a real host)
 * and records every request. A route may hold a list of replies, used one after the other.
 */
export function fakeFetch(routes: Record<string, Route | Route[]>) {
  const calls: Call[] = [];
  const used = new Map<string, number>();
  const impl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      url: String(input),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body === undefined ? undefined : String(init.body),
    };
    calls.push(call);
    const key = `${call.method} ${call.url}`;
    const entry = routes[key];
    if (entry === undefined) {
      return new Response(JSON.stringify({ message: `no fake route for ${key}` }), { status: 404 });
    }
    let route: Route;
    if (Array.isArray(entry)) {
      const index = used.get(key) ?? 0;
      used.set(key, index + 1);
      route = entry[Math.min(index, entry.length - 1)];
    } else {
      route = entry;
    }
    const reply = typeof route === 'function' ? route(call) : route;
    if (reply instanceof Error) {
      throw reply;
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(reply.headers ?? {})) {
      for (const single of Array.isArray(value) ? value : [value]) {
        headers.append(name, single);
      }
    }
    const body =
      reply.body === undefined
        ? null
        : Buffer.isBuffer(reply.body)
          ? new Uint8Array(reply.body)
          : typeof reply.body === 'string'
            ? reply.body
            : JSON.stringify(reply.body);
    return new Response(body, { status: reply.status ?? 200, headers });
  });
  return { fetch: impl as unknown as Fetch, calls };
}

/** Body of a recorded call parsed as JSON. */
export function jsonBody(call: Call | undefined): unknown {
  return call?.body === undefined ? undefined : JSON.parse(call.body);
}
