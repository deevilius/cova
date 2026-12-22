import { execFile } from 'node:child_process';
import path from 'node:path';

import type { EnvironmentDefinition } from '@comdirect-qa/cova-core';

import { CliError } from '../output.js';
import { loadEnvironments } from '../project.js';
import { box, heading, style, symbols, table } from '../ui/theme.js';
import type { ProjectInfo } from '../workspace.js';
import { findPlaceholders } from './doctor.js';
import { resolvePlaywrightCli } from './run.js';

export interface TestCase {
  file: string;
  line: number;
  title: string;
  tags: string[];
  /** Playwright projects the test runs in, e.g. `int-chromium`. */
  projects: string[];
}

export interface TestCatalog {
  tests: TestCase[];
  /** Playwright project names, e.g. `int-chromium`, `int-api`. */
  projects: string[];
}

export interface ProjectOverview {
  project: ProjectInfo;
  environments: EnvironmentDefinition[];
  browsers: string[];
  catalog: TestCatalog;
}

export interface JsonSuite {
  title: string;
  file?: string;
  specs?: Array<{
    title: string;
    file: string;
    line: number;
    tags?: string[];
    tests: Array<{ projectName: string }>;
  }>;
  suites?: JsonSuite[];
}

export interface JsonReport {
  config: { projects: Array<{ name: string }> };
  suites: JsonSuite[];
  errors?: Array<{ message?: string }>;
}

/** Turns Playwright's JSON report (of `--list` or a run) into a flat list of tests with titles including describe blocks. */
export function catalogFromReport(report: JsonReport): TestCatalog {
  const tests: TestCase[] = [];
  const walk = (suite: JsonSuite, titles: string[], isFile = false) => {
    // top-level suites are files: their title is the file path, not a describe block
    const path = isFile ? titles : [...titles, suite.title].filter(Boolean);
    for (const spec of suite.specs ?? []) {
      tests.push({
        file: spec.file.replaceAll('\\', '/'),
        line: spec.line,
        title: [...path, spec.title].join(' › '),
        tags: (spec.tags ?? []).map((tag) => (tag.startsWith('@') ? tag : `@${tag}`)),
        projects: spec.tests.map((test) => test.projectName),
      });
    }
    for (const child of suite.suites ?? []) {
      walk(child, path);
    }
  };
  for (const suite of report.suites) {
    walk(suite, [], true);
  }
  return { tests, projects: report.config.projects.map((project) => project.name) };
}

/** Lists all tests of a project in all environments, without running them. */
export function collectTests(root: string): Promise<TestCatalog> {
  const cli = resolvePlaywrightCli(root);
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [cli, 'test', '--list', '--reporter=json'],
      {
        cwd: root,
        env: { ...process.env, TEST_ENV: 'all', CI: '', COVA_QUARANTINE: 'off' },
        maxBuffer: 64 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        try {
          const report = JSON.parse(stdout) as JsonReport;
          const problems = (report.errors ?? []).map((problem) => problem.message).filter(Boolean);
          if (problems.length > 0) {
            reject(new CliError(`Listing tests of ${root} failed:\n${problems.join('\n')}`));
            return;
          }
          resolve(catalogFromReport(report));
        } catch {
          reject(new CliError(`Listing tests of ${root} failed:\n${stderr || error?.message || stdout}`));
        }
      },
    );
  });
}

/** Browsers of a project, derived from its Playwright project names (`<env>-<browser>`). */
export function browsersOf(catalog: TestCatalog, environments: EnvironmentDefinition[]): string[] {
  const names = environments.map((environment) => environment.name);
  const browsers = catalog.projects.flatMap((project) => {
    const environment = names.find((name) => project.startsWith(`${name}-`));
    const browser = environment ? project.slice(environment.length + 1) : undefined;
    return browser && browser !== 'api' ? [browser] : [];
  });
  return [...new Set(browsers)];
}

/** Tags of all tests with the number of tests carrying them, most used first. */
export function tagCounts(tests: TestCase[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const test of tests) {
    for (const tag of new Set(test.tags)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export async function projectOverview(project: ProjectInfo): Promise<ProjectOverview> {
  const environments = await loadEnvironments(project.root);
  const catalog = await collectTests(project.root);
  return { project, environments, browsers: browsersOf(catalog, environments), catalog };
}

/** `cova list` – projects with environments, browsers, tags and tests. */
export function printOverview(overview: ProjectOverview, { tests = false } = {}): void {
  const { project, environments, browsers, catalog } = overview;

  const environmentText = environments
    .map((environment) => {
      const placeholder = findPlaceholders(environment).length > 0;
      const guard =
        environment.onlyTags.length > 0 ? style.dim(` only ${environment.onlyTags.join(',')}`) : '';
      return `${placeholder ? style.yellow(environment.name) : style.green(environment.name)}${guard}`;
    })
    .join('  ');
  const hasPlaceholders = environments.some((environment) => findPlaceholders(environment).length > 0);
  const tags = tagCounts(catalog.tests);

  const lines = [
    `${style.dim('Environments')}  ${environmentText}`,
    `${style.dim('Browsers    ')}  ${browsers.length > 0 ? browsers.join(', ') : style.dim('– (API only)')}`,
    `${style.dim('Tests       ')}  ${style.bold(String(catalog.tests.length))} in ${plural(new Set(catalog.tests.map((test) => test.file)).size, 'file')}`,
    `${style.dim('Tags        ')}  ${tags.length > 0 ? tags.map(([tag, count]) => `${style.secondary(tag)} ${style.dim(String(count))}`).join('  ') : style.dim('–')}`,
    ...(hasPlaceholders
      ? ['', style.yellow(`${symbols.warn} placeholder addresses – see "cova doctor"`)]
      : []),
  ];

  const title = `${project.name}${project.description ? style.dim(` · ${project.description}`) : ''}`;
  console.log(box(lines, { title, color: style.accent }));

  if (tests) {
    const byFile = new Map<string, TestCase[]>();
    for (const test of catalog.tests) {
      byFile.set(test.file, [...(byFile.get(test.file) ?? []), test]);
    }
    for (const [file, fileTests] of byFile) {
      console.log(`\n  ${heading(file)}`);
      console.log(
        table(
          [{ header: 'line', align: 'right' }, { header: 'test' }, { header: 'tags' }, { header: 'runs in' }],
          fileTests.map((test) => [
            String(test.line),
            test.title,
            style.secondary(test.tags.join(' ')),
            style.dim(summarizeProjects(test.projects, environments)),
          ]),
          { indent: 4 },
        ),
      );
    }
  }
  console.log('');
}

/** `int-chromium, int-firefox, abn-chromium` → `int, abn × chromium, firefox`. */
function summarizeProjects(projects: string[], environments: EnvironmentDefinition[]): string {
  const envs = environments
    .map((environment) => environment.name)
    .filter((name) => projects.some((project) => project.startsWith(`${name}-`)));
  const targets = [...new Set(projects.map((project) => project.slice(project.indexOf('-') + 1)))];
  return `${envs.join(', ')} × ${targets.join(', ')}`;
}

export function overviewJson(overview: ProjectOverview) {
  return {
    name: overview.project.name,
    packageName: overview.project.packageName,
    root: path.relative(process.cwd(), overview.project.root) || '.',
    environments: overview.environments.map((environment) => ({
      name: environment.name,
      description: environment.description,
      placeholders: findPlaceholders(environment),
      onlyTags: environment.onlyTags,
      excludeTags: environment.excludeTags,
    })),
    browsers: overview.browsers,
    tags: Object.fromEntries(tagCounts(overview.catalog.tests)),
    tests: overview.catalog.tests,
  };
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
