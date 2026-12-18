import { useEffect, useRef } from 'react';

type Listener = (data: unknown) => void;

let source: EventSource | undefined;
const listeners = new Map<string, Set<Listener>>();

/** Adds a listener for one event type of `/api/events`; the page keeps one connection for all of them. */
export function subscribe(type: string, listener: Listener): () => void {
  if (typeof EventSource === 'undefined') {
    return () => {};
  }
  source ??= new EventSource('/api/events');
  let set = listeners.get(type);
  if (!set) {
    const forType = new Set<Listener>();
    listeners.set(type, forType);
    set = forType;
    source.addEventListener(type, (event) => {
      const data: unknown = JSON.parse((event as MessageEvent<string>).data);
      for (const each of forType) {
        each(data);
      }
    });
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if ([...listeners.values()].every((each) => each.size === 0)) {
      source?.close();
      source = undefined;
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
