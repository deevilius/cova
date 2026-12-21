import fs from 'node:fs';
import path from 'node:path';

import { parseSimpleYaml, type QaProblem } from '../commands/frontMatter.js';

/**
 * Release scopes saved by older versions of COVA Studio (`qa/releases/<version>.yml`). Release scope, go/no-go and
 * traceability are done in Octane since decision 0007; the files stay valid and `cova qa check` still reads them:
 *
 * ```yaml
 * type: release
 * version: '2026.12'
 * jira: SHOP                  # Jira project of the fix version
 * stage: abn                  # stage the acceptance runs on
 * tickets: [SHOP-101, SHOP-102]
 * cases: [SAUCE-TC-0003, SAUCE-TC-0005]
 * ```
 */

export const RELEASES_DIR = path.join('qa', 'releases');
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$/;
const TICKET = /^[A-Z][A-Z0-9_]*-\d+$/;
const CASE = /^[A-Z][A-Z0-9]*-TC-\d{4,}$/;
const KNOWN = new Set(['type', 'version', 'jira', 'stage', 'tickets', 'cases', 'created', 'notes']);

export interface Release {
  version: string;
  jira?: string;
  stage?: string;
  created?: string;
  notes?: string;
  tickets: string[];
  cases: string[];
}

export interface ReleaseFile extends Release {
  /** Relative to the repository root, forward slashes. */
  file: string;
}

/** `qa/releases/2026.12.yml` – the version with everything but letters, digits, dot and dash as `-`. */
export function releaseFileName(version: string): string {
  return `${version.trim().replace(/[^A-Za-z0-9.-]+/g, '-')}.yml`;
}

/** Checks a release; messages without file name. */
export function validateRelease(release: Release): string[] {
  const errors: string[] = [];
  if (!VERSION.test(release.version)) {
    errors.push('version: the Jira fix version, e.g. 2026.12 (letters, digits, . _ - and spaces)');
  }
  if (release.jira !== undefined && !/^[A-Z][A-Z0-9_]*$/.test(release.jira)) {
    errors.push('jira: a Jira project key, e.g. SHOP');
  }
  if (release.stage !== undefined && !/^[a-z0-9][a-z0-9-]*$/.test(release.stage)) {
    errors.push('stage: the name of a stage, e.g. abn');
  }
  const bad = (values: string[], pattern: RegExp) => values.filter((value) => !pattern.test(value));
  if (bad(release.tickets, TICKET).length) {
    errors.push(`tickets: not Jira keys: ${bad(release.tickets, TICKET).join(', ')}`);
  }
  if (bad(release.cases, CASE).length) {
    errors.push(`cases: not test case ids: ${bad(release.cases, CASE).join(', ')}`);
  }
  if (new Set(release.cases).size !== release.cases.length) {
    errors.push('cases: an id is listed twice');
  }
  return errors;
}

/** A release file with what is wrong in it. */
export function parseRelease(text: string): { release: Release; errors: string[] } {
  const { data, errors } = parseSimpleYaml(text);
  const text_ = (key: string) => (typeof data[key] === 'string' ? (data[key] as string) : undefined);
  const list = (key: string) => {
    const value = data[key];
    if (value === undefined) {
      return [];
    }
    if (!Array.isArray(value)) {
      errors.push(`${key} must be a list`);
      return [];
    }
    return value;
  };
  for (const key of Object.keys(data)) {
    if (!KNOWN.has(key)) {
      errors.push(`unknown key "${key}"`);
    }
  }
  if (data.type !== 'release') {
    errors.push('type: release is missing');
  }
  const release: Release = {
    version: text_('version') ?? '',
    ...(text_('jira') ? { jira: text_('jira') } : {}),
    ...(text_('stage') ? { stage: text_('stage') } : {}),
    ...(text_('created') ? { created: text_('created') } : {}),
    ...(text_('notes') ? { notes: text_('notes') } : {}),
    tickets: list('tickets'),
    cases: list('cases'),
  };
  return { release, errors: [...errors, ...validateRelease(release)] };
}

/** The release files of a repository, newest version name first, with their problems. */
export function scanReleases(root: string): { releases: ReleaseFile[]; problems: QaProblem[] } {
  const dir = path.join(root, RELEASES_DIR);
  const releases: ReleaseFile[] = [];
  const problems: QaProblem[] = [];
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((name) => name.endsWith('.yml'));
  } catch {
    return { releases, problems };
  }
  for (const name of names) {
    const file = `qa/releases/${name}`;
    const { release, errors } = parseRelease(fs.readFileSync(path.join(dir, name), 'utf8'));
    errors.forEach((message) => problems.push({ file, level: 'error', message }));
    if (release.version && releaseFileName(release.version) !== name) {
      problems.push({
        file,
        level: 'error',
        message: `file name must be ${releaseFileName(release.version)}`,
      });
    }
    releases.push({ ...release, file });
  }
  releases.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  return { releases, problems };
}
