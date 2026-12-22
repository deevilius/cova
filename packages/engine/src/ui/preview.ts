import { quarantinePattern, tagRestriction } from '@comdirect-qa/cova-core/config';

import type { ProjectOverview } from '../commands/list.js';
import { quarantineOf, type RunOptions } from '../commands/run.js';
import { domainOfSpec } from '../domains.js';
import { selectStages } from '../project.js';
import { style, symbols } from './theme.js';

export interface PreviewRow {
  project: string;
  stage: string;
  production: boolean;
  browsers: string[];
  /** Tests that will run in this stage (at least one browser). */
  tests: number;
  /** Test × browser combinations. */
  runs: number;
}

const normalizeTags = (tags: string[] | undefined) =>
  (tags ?? [])
    .flatMap((tag) => tag.split(','))
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith('@') ? tag : `@${tag}`));

/**
 * What a run would do, per project and stage, from the test lists of the projects: which browsers and how many
 * tests – after `--tag`, `--exclude-tag` and the stage's own tag rules. `--last-failed` and arguments for
 * Playwright are not taken into account.
 */
export function previewRun(overviews: ProjectOverview[], options: RunOptions): PreviewRow[] {
  const include = normalizeTags(options.tags);
  const exclude = normalizeTags(options.excludeTags);
  const wanted = options.browsers
    ?.split(',')
    .map((browser) => browser.trim())
    .filter(Boolean);

  return overviews.flatMap((overview) => {
    const quarantine = quarantinePattern(quarantineOf(overview.project.root));
    return selectStages(overview.environments, options.env, { project: overview.project.name }).map(
      (environment) => {
        const browsers = wanted
          ? overview.browsers.filter((browser) => wanted.includes(browser))
          : overview.browsers;
        // the catalog has the listed stages only; one of a pattern (test21) runs the same specs as the first of them
        const listed = overview.environments.some(({ name }) => name === environment.name)
          ? environment.name
          : overview.environments[0]?.name;
        const playwrightProjects = new Set([
          ...browsers.map((browser) => `${listed}-${browser}`),
          `${listed}-api`,
        ]);
        const rules = {
          name: environment.name,
          onlyTags: environment.onlyTags ?? [],
          excludeTags: environment.excludeTags ?? [],
        };
        let tests = 0;
        let runs = 0;
        for (const test of overview.catalog.tests) {
          const resting = quarantine?.test(` ${test.file} ${test.title.split(' › ').join(' ')}`) ?? false;
          if (resting !== (options.quarantined ?? false)) {
            continue;
          }
          if (options.domains?.length && !options.domains.includes(domainOfSpec(test.file) ?? '')) {
            continue;
          }
          if (include.length > 0 && !test.tags.some((tag) => include.includes(tag))) {
            continue;
          }
          if (test.tags.some((tag) => exclude.includes(tag))) {
            continue;
          }
          if (tagRestriction(test.tags, rules)) {
            continue;
          }
          const matching = test.projects.filter((name) => playwrightProjects.has(name)).length;
          if (matching > 0) {
            tests++;
            runs += matching;
          }
        }
        return {
          project: overview.project.name,
          stage: environment.name,
          production: environment.production ?? false,
          browsers,
          tests,
          runs,
        };
      },
    );
  });
}

/** The preview as lines for the terminal. */
export function formatPreview(rows: PreviewRow[], options: RunOptions): string[] {
  const tags = normalizeTags(options.tags);
  const filters = [
    ...(options.domains?.length ? [`domain ${options.domains.join(',')}`] : []),
    tags.length > 0 ? `tags ${tags.join(',')}` : 'all tags',
    ...(options.excludeTags?.length ? [`not ${normalizeTags(options.excludeTags).join(',')}`] : []),
    ...(options.lastFailed ? ['only last failed'] : []),
    ...(options.quarantined ? ['only quarantine'] : []),
  ].join(' · ');
  return [
    ...rows.map(
      (row) =>
        `${row.tests > 0 ? style.green(symbols.ok) : style.yellow(symbols.warn)} ${style.bold(row.project)} ` +
        `${style.dim('·')} ${row.production ? style.red(`${row.stage} (production)`) : row.stage} ` +
        `${style.dim('·')} ${row.browsers.join(',') || style.dim('api only')} ` +
        `${style.dim(symbols.arrow)} ${row.tests} test${row.tests === 1 ? '' : 's'}` +
        (row.runs !== row.tests ? style.dim(` (${row.runs} runs)`) : ''),
    ),
    style.dim(`  ${filters}`),
  ];
}
