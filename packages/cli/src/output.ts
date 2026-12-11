import { style, symbols } from './ui/theme';

export const { bold, dim, green, red, yellow, cyan } = style;

const line = (symbol: string, text: string, indent: number) =>
  console.log(`${' '.repeat(indent)}${symbol} ${text}`);

export const ok = (text: string, indent = 0) => line(green(symbols.ok), text, indent);
export const fail = (text: string, indent = 0) => line(red(symbols.fail), text, indent);
export const warn = (text: string, indent = 0) => line(yellow(symbols.warn), text, indent);
export const info = (text: string, indent = 0) => line(cyan(symbols.info), text, indent);

export class CliError extends Error {
  constructor(
    message: string,
    public readonly exitCode = 1,
  ) {
    super(message);
    this.name = 'CliError';
  }
}

/** Interactive prompts only for a person at a terminal – never in CI, pipes or with --no-interactive. */
export function isInteractive(flag?: boolean, env: NodeJS.ProcessEnv = process.env): boolean {
  if (flag === false || env.CI || env.TYRELL_NO_INTERACTIVE) {
    return false;
  }
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}
