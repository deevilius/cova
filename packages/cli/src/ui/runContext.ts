import {
  DEFAULT_TRACE,
  type EnvironmentDefinition,
  isSecretRef,
  selectEnvironments,
} from '@comdirect-qa/cova-core/config';

import { loadEnvironments } from '../project';
import { banner, readout } from './theme';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { version } = require('../../package.json') as { version: string };

export interface RunContext {
  /** The selected environments, in run order. */
  environments: EnvironmentDefinition[];
  /** Arguments passed through to Playwright (`-- --headed --trace on`). */
  extraArgs?: string[];
  /** `cova debug` always opens a browser window. */
  headed?: boolean;
}

/**
 * The databases of an environment for the banner: the service of a plaintext connect string
 * (`db.example:1521/T00` → `T00`), else the alias. Secrets are never resolved.
 */
export function databaseLabel(environment: EnvironmentDefinition): string | undefined {
  const labels = Object.entries(environment.databases).map(([alias, database]) =>
    isSecretRef(database.connectString) || typeof database.connectString !== 'string'
      ? alias
      : (database.connectString.split('/').pop() ?? alias),
  );
  return labels.length > 0 ? labels.join(',') : undefined;
}

/** The value of `--trace <mode>` or `--trace=<mode>` in the arguments for Playwright. */
function traceOf(args: string[]): string | undefined {
  for (const [index, arg] of args.entries()) {
    if (arg.startsWith('--trace=')) {
      return arg.slice('--trace='.length);
    }
    if (arg === '--trace') {
      return args[index + 1];
    }
  }
  return undefined;
}

/** The status lines of a run: `ENV: int | DB: T00` and `MODE: headless | TRACE: on-first-retry`. */
export function runReadout({ environments, extraArgs = [], headed = false }: RunContext): string[] {
  const unique = (values: Array<string | undefined>) => [
    ...new Set(values.filter((value): value is string => Boolean(value))),
  ];
  const stages = unique(environments.map((environment) => environment.name));
  const databases = unique(environments.map(databaseLabel));
  return [
    readout([
      ['stage', stages.join(',') || '–'],
      ['db', databases.join(',') || '–'],
    ]),
    readout([
      ['mode', headed || extraArgs.includes('--headed') ? 'headed' : 'headless'],
      ['trace', traceOf(extraArgs) ?? DEFAULT_TRACE],
    ]),
  ];
}

/**
 * Prints the banner with the status of a run, only for a person at a terminal: CI logs and piped output stay
 * free of it. Selectors that don't resolve are left for the run itself to report.
 */
export async function printRunBanner(
  roots: string[],
  selector: string | undefined,
  options: Omit<RunContext, 'environments'> = {},
): Promise<void> {
  if (!process.stdout.isTTY) {
    return;
  }
  const environments: EnvironmentDefinition[] = [];
  for (const root of roots) {
    try {
      environments.push(...selectEnvironments(await loadEnvironments(root), selector));
    } catch {
      return;
    }
  }
  console.log(banner(version, runReadout({ ...options, environments })));
}
