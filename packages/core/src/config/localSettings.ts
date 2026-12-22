import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { parse as parseDotenv } from 'dotenv';

/** The settings of one user, written by COVA Studio (Connections): `%USERPROFILE%\.cova\settings.json`. */
export function userSettingsFile(home = os.homedir()): string {
  return path.join(home, '.cova', 'settings.json');
}

/** The variables of the settings file; empty without a (readable) file. */
export function readUserSettings(file: string): Record<string, string> {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { variables?: Record<string, unknown> };
    return Object.fromEntries(
      Object.entries(data.variables ?? {}).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch {
    return {};
  }
}

export interface LocalSettingsOptions {
  /** Where to start looking for `.env`. Default: `process.cwd()`. */
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  settingsFile?: string;
}

/**
 * Values that must not be in the repository but are needed to define environments, such as internal addresses:
 * from the environment, then `.env` of the current directory up to the repository root, then the user's settings file.
 * Reads the files once; the returned function looks a variable up.
 */
export function localSettings(options: LocalSettingsOptions = {}): (variable: string) => string | undefined {
  const env = options.env ?? process.env;
  const files = dotenvFiles(options.cwd ?? process.cwd()).map(readDotenv);
  const settings = readUserSettings(options.settingsFile ?? userSettingsFile());
  return (variable) =>
    [env, ...files, settings].map((source) => source[variable]?.trim()).find((value) => Boolean(value));
}

function readDotenv(file: string): Record<string, string> {
  try {
    return parseDotenv(fs.readFileSync(file));
  } catch {
    return {};
  }
}

/** `.env` in `dir` and its parents, up to the root of the repository. */
function dotenvFiles(dir: string): string[] {
  const files: string[] = [];
  let current = path.resolve(dir);
  while (true) {
    files.push(path.join(current, '.env'));
    const parent = path.dirname(current);
    if (parent === current || fs.existsSync(path.join(current, '.git'))) {
      return files;
    }
    current = parent;
  }
}
