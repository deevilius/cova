import type { ServerResponse } from 'node:http';

/** An event the server pushes to every open page of COVA Studio (server-sent events). */
export interface StudioEvent {
  type: string;
  data: unknown;
}

/** How often an idle connection gets a comment line, so proxies and the browser keep it open. */
export const HEARTBEAT_MS = 15_000;

/** Formats one server-sent event. */
export function formatEvent(event: StudioEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
}

/** The open `/api/events` streams; `publish` sends an event to all of them. */
export class EventHub {
  private readonly clients = new Set<ServerResponse>();
  private readonly heartbeat: NodeJS.Timeout;

  constructor(heartbeatMs = HEARTBEAT_MS) {
    this.heartbeat = setInterval(() => this.write(': heartbeat\n\n'), heartbeatMs);
    this.heartbeat.unref();
  }

  /** Number of open streams. */
  get size(): number {
    return this.clients.size;
  }

  /** Turns a response into an event stream until the page closes it. */
  subscribe(response: ServerResponse, headers: Record<string, string> = {}): void {
    response.writeHead(200, {
      ...headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    response.write(formatEvent({ type: 'hello', data: { time: Date.now() } }));
    this.clients.add(response);
    response.on('close', () => this.clients.delete(response));
  }

  publish(type: string, data: unknown): void {
    this.write(formatEvent({ type, data }));
  }

  close(): void {
    clearInterval(this.heartbeat);
    for (const client of this.clients) {
      client.end();
    }
    this.clients.clear();
  }

  private write(chunk: string): void {
    for (const client of this.clients) {
      client.write(chunk);
    }
  }
}
