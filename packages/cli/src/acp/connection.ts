import { type ChildProcess, spawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

import { CliError } from '../output.js';

/** A JSON-RPC error as the agent sends it. */
export interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

/** Thrown for an error answer of the agent. */
export class AcpError extends Error {
  constructor(
    readonly method: string,
    readonly error: RpcError,
  ) {
    super(`${method}: ${error.message} (${error.code})`);
    this.name = 'AcpError';
  }
}

type RequestHandler = (params: unknown) => Promise<unknown> | unknown;
type NotificationHandler = (method: string, params: unknown) => void;

interface Message {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: RpcError;
}

export const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;

/**
 * Minimal JSON-RPC 2.0 connection over newline-delimited JSON, as the Agent Client Protocol (ACP) uses it on
 * stdio. Both sides send requests: cova asks the agent (`session/prompt`), the agent asks cova
 * (`session/request_permission`, `elicitation/create`).
 */
export class AcpConnection {
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { method: string; resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private readonly handlers = new Map<string, RequestHandler>();
  private readonly listeners: NotificationHandler[] = [];
  private buffer = '';
  private closedWith: Error | undefined;

  constructor(
    input: Readable,
    private readonly output: Writable,
  ) {
    input.setEncoding('utf8');
    input.on('data', (chunk: string) => this.receive(chunk));
    input.on('end', () => this.close(new CliError('GitHub Copilot CLI ended the session.')));
  }

  /** Sends a request and waits for its answer. */
  request<T = unknown>(method: string, params?: unknown): Promise<T> {
    if (this.closedWith) {
      return Promise.reject(this.closedWith);
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { method, resolve: resolve as (value: unknown) => void, reject });
      this.send({ id, method, params });
    });
  }

  /** Sends a notification (no answer). */
  notify(method: string, params?: unknown): void {
    if (!this.closedWith) {
      this.send({ method, params });
    }
  }

  /** Answers the agent's requests of one method; requests without a handler get "method not found". */
  handle(method: string, handler: RequestHandler): void {
    this.handlers.set(method, handler);
  }

  /** Listens to the agent's notifications (e.g. `session/update`). */
  onNotification(listener: NotificationHandler): void {
    this.listeners.push(listener);
  }

  /** Rejects every open request; later requests fail at once. */
  close(reason: Error = new CliError('The agent session is closed.')): void {
    if (this.closedWith) {
      return;
    }
    this.closedWith = reason;
    for (const { reject } of this.pending.values()) {
      reject(reason);
    }
    this.pending.clear();
  }

  private send(message: Message): void {
    this.output.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  }

  private receive(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (line) {
        this.dispatch(line);
      }
    }
  }

  private dispatch(line: string): void {
    let message: Message;
    try {
      message = JSON.parse(line) as Message;
    } catch {
      return; // not a protocol message (e.g. a stray log line)
    }
    if (message.method !== undefined && message.id !== undefined && message.id !== null) {
      void this.answer(message.id, message.method, message.params);
    } else if (message.method !== undefined) {
      for (const listener of this.listeners) {
        listener(message.method, message.params);
      }
    } else if (typeof message.id === 'number') {
      const pending = this.pending.get(message.id);
      if (!pending) {
        return;
      }
      this.pending.delete(message.id);
      if (message.error) {
        pending.reject(new AcpError(pending.method, message.error));
      } else {
        pending.resolve(message.result);
      }
    }
  }

  private async answer(id: number | string, method: string, params: unknown): Promise<void> {
    const handler = this.handlers.get(method);
    if (!handler) {
      this.send({ id, error: { code: METHOD_NOT_FOUND, message: `Method not found: ${method}` } });
      return;
    }
    try {
      this.send({ id, result: await handler(params) });
    } catch (error) {
      this.send({
        id,
        error: { code: INTERNAL_ERROR, message: error instanceof Error ? error.message : String(error) },
      });
    }
  }
}

export interface CopilotProcess {
  connection: AcpConnection;
  child: ChildProcess;
  /** What Copilot wrote to stderr – for error messages. */
  stderr: () => string;
}

/** Starts `copilot --acp` (without a shell, so arguments reach it unchanged) and connects to it. */
export function spawnCopilotAcp(
  copilot: { command: string; args: string[] },
  { agent, cwd }: { agent: string; cwd: string },
): CopilotProcess {
  const child = spawn(copilot.command, [...copilot.args, '--acp', `--agent=${agent}`], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    // own process group: Ctrl+C in cova cancels the turn instead of killing Copilot. Not on Windows – there a
    // detached Copilot has no console, so the real copilot.exe behind a shim (VS Code's) opens a window of its
    // own; cova reads Ctrl+C as a key in raw mode there, so no Ctrl+C signal reaches Copilot.
    detached: process.platform !== 'win32',
    windowsHide: true,
  });
  const kill = () => child.kill();
  process.once('exit', kill);
  child.once('exit', () => process.removeListener('exit', kill));
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => (stderr = (stderr + chunk).slice(-4000)));
  child.stdin.on('error', () => undefined); // EPIPE after Copilot ended – reported by the exit handler
  const connection = new AcpConnection(child.stdout, child.stdin);
  child.on('error', (error) =>
    connection.close(new CliError(`Could not start GitHub Copilot CLI: ${error.message}`)),
  );
  child.on('exit', (code) =>
    connection.close(
      new CliError(
        `GitHub Copilot CLI ended (exit code ${code ?? '?'})${stderr.trim() ? `: ${stderr.trim()}` : '.'}`,
      ),
    ),
  );
  return { connection, child, stderr: () => stderr };
}
