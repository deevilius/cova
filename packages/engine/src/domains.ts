import fs from 'node:fs';
import path from 'node:path';

import { scanLibrary } from './commands/library.js';
import { CliError, didYouMean } from './output.js';
import { findWorkspace, type ProjectInfo } from './workspace.js';

/** Names of `--domain`: comma-separated and repeatable. */
export const domainNames = (values: string[] | undefined): string[] => [
  ...new Set(
    (values ?? [])
      .flatMap((value) => value.split(','))
      .map((name) => name.trim())
      .filter(Boolean),
  ),
];

/** The file filter for Playwright: the specs in `spec/<kind>/<domain>/` (a regular expression on the path). */
export const domainPattern = (domains: string[]): string => `spec/[^/]+/(?:${domains.join('|')})/`;

/** The domain of a spec file, `spec/web/banking/…` → `banking`; undefined for a spec directly in `spec/<kind>/`. */
export function domainOfSpec(file: string): string | undefined {
  const folders = file.split(/[\\/]/).slice(0, -1);
  return (folders[0] === 'spec' ? folders.slice(1) : folders)[1];
}

const hasSpecs = (root: string, domain: string): boolean => {
  const spec = path.join(root, 'spec');
  return (
    fs.existsSync(spec) &&
    fs.readdirSync(spec, { withFileTypes: true }).some((kind) => {
      const folder = path.join(spec, kind.name, domain);
      return (
        kind.isDirectory() &&
        fs.existsSync(folder) &&
        fs.readdirSync(folder, { recursive: true }).some((file) => String(file).endsWith('.spec.ts'))
      );
    })
  );
};

/**
 * The projects that have specs of these domains, and the others. A domain no project of the repository knows is an
 * error: a typo must not end as a green run without tests.
 */
export function fitDomains(
  projects: ProjectInfo[],
  domains: string[],
): { projects: ProjectInfo[]; skipped: ProjectInfo[] } {
  if (domains.length === 0) {
    return { projects, skipped: [] };
  }
  const everyone = projects.flatMap((project) => findWorkspace(project.root)?.projects ?? [project]);
  const known = [
    ...new Set(
      everyone.flatMap((project) =>
        scanLibrary(project.root, project.name).domains.map((domain) => domain.name),
      ),
    ),
  ];
  for (const domain of domains) {
    if (!known.includes(domain)) {
      throw new CliError(
        `Unknown domain "${domain}".${didYouMean(domain, known)} Domains: ${known.join(', ') || 'none'}`,
      );
    }
  }
  const has = (project: ProjectInfo) => domains.some((domain) => hasSpecs(project.root, domain));
  return { projects: projects.filter(has), skipped: projects.filter((project) => !has(project)) };
}
