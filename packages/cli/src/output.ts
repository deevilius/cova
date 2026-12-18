import { style, symbols } from './ui/theme.js';

export const { bold, dim, green, red, yellow, cyan } = style;

const line = (symbol: string, text: string, indent: number) =>
  console.log(`${' '.repeat(indent)}${symbol} ${text}`);

export const ok = (text: string, indent = 0) => line(green(symbols.ok), text, indent);
export const fail = (text: string, indent = 0) => line(red(symbols.fail), text, indent);
export const warn = (text: string, indent = 0) => line(yellow(symbols.warn), text, indent);
export const info = (text: string, indent = 0) => line(cyan(symbols.info), text, indent);

/**
 * Whether an error is meant for the user as it is – a {@link CliError} or an error of a COVA package such as
 * `ConfluenceError` – rather than a bug that needs its stack trace.
 */
export function isUserError(error: unknown): error is Error & { exitCode?: number } {
  return (
    error instanceof CliError ||
    (error instanceof Error && (error.name === 'ConfluenceError' || error.name === 'IntegrationError'))
  );
}

export class CliError extends Error {
  constructor(
    message: string,
    public readonly exitCode = 1,
  ) {
    super(message);
    this.name = 'CliError';
  }
}

/** Number of single-character edits between two words; swapping two neighbours counts as one (`rnu` → `run`). */
export function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
      }
    }
  }
  return d[a.length]![b.length]!;
}

/** The candidate a mistyped word most likely meant (`tset` → `test`), or `undefined` if none is close. */
export function suggest(input: string, candidates: readonly string[]): string | undefined {
  const word = input.toLowerCase();
  const prefixed = candidates.filter((candidate) => candidate.toLowerCase().startsWith(word));
  if (word.length >= 2 && prefixed.length === 1) {
    return prefixed[0];
  }
  const limit = Math.max(1, Math.floor(word.length / 3));
  return candidates
    .map((candidate) => ({ candidate, distance: editDistance(word, candidate.toLowerCase()) }))
    .filter(({ distance }) => distance <= limit)
    .sort((a, b) => a.distance - b.distance)[0]?.candidate;
}

/** ` Did you mean "x"?` or an empty string. */
export function didYouMean(input: string, candidates: readonly string[]): string {
  const suggestion = suggest(input, candidates);
  return suggestion ? ` Did you mean "${suggestion}"?` : '';
}

/** Interactive prompts only for a person at a terminal – never in CI, pipes or with --no-interactive. */
export function isInteractive(flag?: boolean, env: NodeJS.ProcessEnv = process.env): boolean {
  if (flag === false || env.CI || env.COVA_NO_INTERACTIVE) {
    return false;
  }
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}
