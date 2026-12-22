import { useEffect, useRef, useState } from 'react';

type Listener = (data: unknown) => void;

/** Whether the server can be reached; `lost` when it was stopped or restarted. */
export type ConnectionState = 'open' | 'lost';

/** The events of the server (packages/server/src/events.ts) that the pages follow. */
const TYPES = ['hello', 'task', 'chat', 'sync', 'file-saved'] as const;

const CHANNEL = 'cova-studio:events';

interface Message {
  type: string;
  data?: unknown;
}

const listeners = new Map<string, Set<Listener>>();
let stop: (() => void) | undefined;

function deliver({ type, data }: Message): void {
  for (const listener of listeners.get(type) ?? []) {
    listener(data);
  }
}

/** Opens the stream of the server and passes on what comes, and whether the connection stands. */
function openStream(pass: (message: Message) => void): () => void {
  const source = new EventSource('/api/events');
  for (const type of TYPES) {
    source.addEventListener(type, (event) =>
      pass({ type, data: JSON.parse((event as MessageEvent<string>).data) as unknown }),
    );
  }
  source.addEventListener('open', () => pass({ type: 'connection', data: 'open' }));
  source.addEventListener('error', () => pass({ type: 'connection', data: 'lost' }));
  return () => source.close();
}

/**
 * Follows the server. A browser opens at most six connections to one server, and every stream keeps one: with a
 * stream per tab the seventh tab would never load. So all tabs share one stream: the tab that gets the lock reads it
 * and passes the events on; when it is closed, the next tab takes over. Without these browser features each tab has
 * its own stream.
 */
function follow(): () => void {
  if (!navigator.locks || typeof BroadcastChannel === 'undefined') {
    return openStream(deliver);
  }
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent<Message>) => deliver(event.data);
  const waiting = new AbortController();
  let release: (() => void) | undefined;
  let closed = false;
  navigator.locks
    .request(CHANNEL, { signal: waiting.signal }, () => {
      if (closed) {
        return undefined;
      }
      const close = openStream((message) => {
        deliver(message);
        channel.postMessage(message);
      });
      return new Promise<void>((resolve) => {
        release = () => {
          close();
          resolve();
        };
      });
    })
    .catch(() => {}); // aborted: the page no longer listens
  return () => {
    closed = true;
    waiting.abort();
    release?.();
    channel.close();
  };
}

/** Adds a listener for one event type of `/api/events`; the page follows the server while it has one. */
export function subscribe(type: string, listener: Listener): () => void {
  if (typeof EventSource === 'undefined') {
    return () => {};
  }
  let set = listeners.get(type);
  if (!set) {
    set = new Set();
    listeners.set(type, set);
  }
  set.add(listener);
  stop ??= follow();
  return () => {
    set.delete(listener);
    if ([...listeners.values()].every((each) => each.size === 0)) {
      stop?.();
      stop = undefined;
      listeners.clear();
    }
  };
}

/** Calls `handler` with the data of every `type` event the server sends while the component is shown. */
export function useServerEvent<T>(type: string, handler: (data: T) => void): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => subscribe(type, (data) => latest.current(data as T)), [type]);
}

/**
 * Calls `load` whenever a stream starts: after a break, or when another tab took it over. What happened in between was
 * not sent, so the page has to ask for the current state.
 */
export function useStreamStart(load: () => void): void {
  useServerEvent('hello', load);
}

/** How long a break may last before the page says so – a sleeping laptop reconnects by itself. */
export const LOST_AFTER_MS = 3_000;

/** Whether the server has been gone for a while. */
export function useServerGone(): boolean {
  const [gone, setGone] = useState(false);
  const timer = useRef<number>(undefined);
  useServerEvent<ConnectionState>('connection', (state) => {
    if (state === 'open') {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      setGone(false);
    } else {
      timer.current ??= window.setTimeout(() => setGone(true), LOST_AFTER_MS);
    }
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return gone;
}
