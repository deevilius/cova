import fs from 'node:fs';
import path from 'node:path';

import { findWorkspace } from '../workspace.js';

/** What the interactive mode remembers between sessions: the last run and the last project / stage. */
export interface Memory {
  /** Folder names of the projects of the last run. */
  projects?: string[];
  /** Stage selector of the last run, e.g. `test` or `feat,test`. */
  stage?: string;
  browsers?: string;
  tags?: string[];
  /** Project and stage of the last session of the app – its start screen pre-selects them. */
  session?: { project?: string; stage?: string };
}

/** Git-ignored like everything under target/. */
export const MEMORY_FILE = path.join('target', '.cova', 'last.json');

function memoryFile(cwd: string): string {
  return path.join(findWorkspace(cwd)?.root ?? cwd, MEMORY_FILE);
}

export function readMemory(cwd = process.cwd()): Memory {
  try {
    const value = JSON.parse(fs.readFileSync(memoryFile(cwd), 'utf8')) as unknown;
    return value && typeof value === 'object' ? (value as Memory) : {};
  } catch {
    return {};
  }
}

/**
 * Remembers what is given; keys left out keep their value (a key given as `undefined` is forgotten). Best effort:
 * a read-only checkout must not break a run.
 */
export function writeMemory(memory: Memory, cwd = process.cwd()): void {
  try {
    const file = memoryFile(cwd);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ ...readMemory(cwd), ...memory }, null, 2)}\n`);
  } catch {
    // ignore
  }
}
