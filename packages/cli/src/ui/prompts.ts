import { CliError } from '../output';

/** @clack/prompts is ESM-only; loaded on demand so that non-interactive use (CI) never needs it. */
export type Prompts = typeof import('@clack/prompts', { with: { 'resolution-mode': 'import' } });

let prompts: Promise<Prompts> | undefined;

export function loadPrompts(): Promise<Prompts> {
  prompts ??= import('@clack/prompts');
  return prompts;
}

/** Unwraps a prompt answer; Ctrl+C ends the CLI with exit code 130. */
export async function answer<T>(value: T): Promise<Exclude<T, symbol>> {
  const { isCancel, cancel } = await loadPrompts();
  if (isCancel(value)) {
    cancel('Cancelled.');
    throw new CliError('Cancelled.', 130);
  }
  return value as Exclude<T, symbol>;
}
