import { CliError } from '../output.js';

/** COVA's terminal prompts (readline); loaded on demand, only when a command asks something. */
export type Prompts = typeof import('./terminalPrompts.js');

let prompts: Promise<Prompts> | undefined;

export function loadPrompts(): Promise<Prompts> {
  prompts ??= import('./terminalPrompts.js');
  return prompts;
}

/** Ctrl+C / Esc in a prompt: the menu goes back to its start, a single command ends with exit code 130. */
export class Cancelled extends CliError {
  constructor() {
    super('Cancelled.', 130);
    this.name = 'Cancelled';
  }
}

/** Unwraps a prompt answer; a cancelled prompt throws {@link Cancelled}. */
export async function answer<T>(value: T): Promise<Exclude<T, symbol>> {
  const { isCancel } = await loadPrompts();
  if (isCancel(value)) {
    throw new Cancelled();
  }
  return value as Exclude<T, symbol>;
}
