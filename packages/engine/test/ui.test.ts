import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { defineEnvironment, secret } from '@comdirect-qa/cova-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { codegenUrl, debugInvocation, uiInvocation } from '../src/commands/debug.js';
import { complete, type CompletionContext, completionScript, scanTags } from '../src/commands/completion.js';
import { browsersOf, catalogFromReport, tagCounts } from '../src/commands/list.js';
import { formatSummary, summarize, type JsonResults } from '../src/commands/summary.js';
import { isInteractive } from '../src/output.js';
import { commandLine } from '../src/runProjects.js';
import { databaseLabel, runReadout } from '../src/ui/runContext.js';
import { banner, box, formatDuration, stripAnsi, table, visibleWidth, voice } from '../src/ui/theme.js';
import { findWorkspace, selectProjects } from '../src/workspace.js';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-ui-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const write = (file: string, content = '') => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), content);
};

describe('theme', () => {
  it('measures text without colour codes', () => {
    expect(visibleWidth('\x1b[32m✔ ok\x1b[39m')).toBe(4);
    expect(stripAnsi('\x1b[1mbold\x1b[22m')).toBe('bold');
  });

  it('draws boxes that fit their content', () => {
    const lines = box(['short', 'a longer line'], { title: 'Title' }).split('\n').map(stripAnsi);
    expect(lines[0]).toBe('╭─ Title ───────╮');
    expect(lines[2]).toBe('│ a longer line │');
    expect(new Set(lines.map((line) => visibleWidth(line))).size).toBe(1);
  });

  it('aligns table columns', () => {
    const lines = table(
      [{ header: 'n', align: 'right' }, { header: 'name' }],
      [
        ['1', 'a'],
        ['10', 'bb'],
      ],
    )
      .split('\n')
      .map(stripAnsi);
    expect(lines).toEqual(['   n  name', '  ──  ────', '   1  a', '  10  bb']);
  });

  it('shows the COVA logo with a status readout beside it', () => {
    const plain = stripAnsi(banner('1.2.3')).split('\n');
    expect(plain[2]).toMatch(/^ {3}\/ _{4}\/\/ .* {3}COMDIRECT VALIDATION ENGINE$/);
    expect(plain[3]).toMatch(/Serenity\/JS \+ Playwright Test$/);
    expect(plain[4]).toMatch(/v1\.2\.3$/);

    const status = stripAnsi(banner('1.2.3', ['ENV: int | DB: T00', 'MODE: headless | TRACE: on'])).split(
      '\n',
    );
    expect(status.slice(3, 6).map((line) => line.slice(31))).toEqual([
      'ENV: int | DB: T00',
      'MODE: headless | TRACE: on',
      'v1.2.3',
    ]);
  });

  it('formats durations', () => {
    expect(formatDuration(850)).toBe('850ms');
    expect(formatDuration(12_340)).toBe('12.3s');
    expect(formatDuration(125_000)).toBe('2m 05s');
  });
});

describe('isInteractive', () => {
  it('never asks in CI or when switched off', () => {
    expect(isInteractive(undefined, { CI: 'true' })).toBe(false);
    expect(isInteractive(false, {})).toBe(false);
    expect(isInteractive(undefined, { COVA_NO_INTERACTIVE: '1' })).toBe(false);
  });
});

describe('workspace', () => {
  beforeEach(() => {
    write('package.json', JSON.stringify({ workspaces: ['packages/*', 'projects/*'] }));
    write('projects/web/playwright.config.ts');
    write('projects/web/package.json', JSON.stringify({ name: '@qa/web', description: 'Website' }));
    write('projects/api/playwright.config.ts');
    write('projects/notes/README.md');
    write('packages/core/package.json', '{}');
  });

  it('finds the COVA projects of the workspace', () => {
    const workspace = findWorkspace(path.join(dir, 'projects', 'web'));
    expect(workspace?.projects.map((project) => project.name)).toEqual(['api', 'web']);
    expect(workspace?.projects[1]).toMatchObject({ packageName: '@qa/web', description: 'Website' });
  });

  it('selects projects by name, package name or "all"', () => {
    expect(selectProjects(dir, { project: 'web' }).projects.map((project) => project.name)).toEqual(['web']);
    expect(selectProjects(dir, { project: '@qa/web,api' }).projects.map((project) => project.name)).toEqual([
      'web',
      'api',
    ]);
    expect(selectProjects(dir, { project: 'all' }).projects).toHaveLength(2);
    expect(() => selectProjects(dir, { project: 'shop' })).toThrow(
      /Unknown project "shop". Projects: api, web/,
    );
  });

  it('uses the project of the current directory, or offers all at the root', () => {
    expect(
      selectProjects(path.join(dir, 'projects', 'web', 'spec'), {}).projects.map((project) => project.name),
    ).toEqual(['web']);
    const atRoot = selectProjects(dir, {});
    expect(atRoot.projects).toEqual([]);
    expect(atRoot.candidates.map((project) => project.name)).toEqual(['api', 'web']);
  });
});

const listReport = {
  config: {
    projects: [
      { name: 'int-chromium' },
      { name: 'int-firefox' },
      { name: 'int-api' },
      { name: 'prod-chromium' },
    ],
  },
  suites: [
    {
      title: 'web\\home.spec.ts',
      file: 'web/home.spec.ts',
      specs: [],
      suites: [
        {
          title: 'Home',
          specs: [
            {
              title: 'loads',
              file: 'web/home.spec.ts',
              line: 7,
              tags: ['smoke', 'prod-safe'],
              tests: [{ projectName: 'int-chromium' }, { projectName: 'prod-chromium' }],
            },
            {
              title: 'orders',
              file: 'web/home.spec.ts',
              line: 12,
              tags: ['smoke'],
              tests: [{ projectName: 'int-chromium' }],
            },
          ],
        },
      ],
    },
  ],
};

describe('list', () => {
  it('flattens the report and normalises tags', () => {
    const catalog = catalogFromReport(listReport);
    expect(catalog.tests[0]).toEqual({
      file: 'web/home.spec.ts',
      line: 7,
      title: 'Home › loads',
      tags: ['@smoke', '@prod-safe'],
      projects: ['int-chromium', 'prod-chromium'],
    });
    expect(tagCounts(catalog.tests)).toEqual([
      ['@smoke', 2],
      ['@prod-safe', 1],
    ]);
  });

  it('derives browsers from project names', () => {
    const environments = [
      defineEnvironment({ ai: 'auto', name: 'int', baseUrl: 'https://example.com' }),
      defineEnvironment({
        ai: 'blocked',
        name: 'prod',
        baseUrl: 'https://example.com',
        production: true,
        onlyTags: ['@prod-safe'],
      }),
    ];
    expect(browsersOf(catalogFromReport(listReport), environments)).toEqual(['chromium', 'firefox']);
  });
});

describe('summary', () => {
  const results: JsonResults = {
    stats: { duration: 12_000, expected: 2, unexpected: 1, flaky: 1, skipped: 1 },
    suites: [
      {
        title: 'web\\home.spec.ts',
        file: 'web/home.spec.ts',
        suites: [
          {
            title: 'Home',
            specs: [
              {
                title: 'loads',
                file: 'web\\home.spec.ts',
                line: 7,
                tests: [
                  { projectName: 'int-chromium', status: 'expected', results: [] },
                  {
                    projectName: 'int-firefox',
                    status: 'unexpected',
                    results: [
                      { status: 'failed', error: { message: '\x1b[31mError: expected 2\x1b[39m\n  at …' } },
                    ],
                  },
                ],
              },
              {
                title: 'logs in',
                file: 'web/home.spec.ts',
                line: 9,
                tests: [
                  {
                    projectName: 'int-chromium',
                    status: 'flaky',
                    results: [
                      {
                        status: 'failed',
                        retry: 0,
                        error: { message: 'Timeout' },
                        attachments: [{ name: 'trace', path: '/t/trace-0.zip' }],
                      },
                      {
                        status: 'passed',
                        retry: 1,
                        attachments: [{ name: 'trace', path: '/t/trace-1.zip' }],
                      },
                    ],
                  },
                  { projectName: 'int-firefox', status: 'skipped', results: [] },
                  { projectName: 'int-chromium', status: 'expected', results: [] },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  it('counts results per status and project', () => {
    const summary = summarize(results);
    expect(summary).toMatchObject({ passed: 2, failed: 1, flaky: 1, skipped: 1, duration: 12_000 });
    expect(summary.projects['int-firefox']).toEqual({ passed: 0, failed: 1, flaky: 0, skipped: 1 });
    expect(summary.failures).toEqual([
      {
        title: 'Home › loads',
        location: 'web/home.spec.ts:7',
        project: 'int-firefox',
        error: 'Error: expected 2',
        details: 'Error: expected 2\n  at …',
        verdict: expect.objectContaining({ kind: 'unclear' }) as unknown,
      },
    ]);
  });

  it('collects flaky tests with the trace of their last attempt', () => {
    expect(summarize(results).flakes).toEqual([
      {
        title: 'Home › logs in',
        location: 'web/home.spec.ts:9',
        project: 'int-chromium',
        error: 'Timeout',
        details: 'Timeout',
        verdict: expect.objectContaining({ kind: 'unclear' }) as unknown,
        trace: '/t/trace-1.zip',
      },
    ]);
  });

  it('shows failures and how to re-run them', () => {
    const text = stripAnsi(formatSummary(summarize(results)));
    expect(text).toContain('2 passed');
    expect(text).toContain('1 failed');
    expect(text).toContain('Home › loads [int-firefox]');
    expect(text).toContain('cova run --last-failed');
  });
});

describe('debug, ui and codegen', () => {
  it('debugs one browser headed with the inspector', () => {
    const { args, env } = debugInvocation({ env: 'int,abn', target: 'spec/web/home.spec.ts:7' });
    expect(args).toEqual([
      'test',
      'spec/web/home.spec.ts:7',
      '--headed',
      '--workers=1',
      '--retries=0',
      '--timeout=0',
    ]);
    expect(env).toEqual({ TEST_ENV: 'int', TEST_BROWSERS: 'chromium', PWDEBUG: '1' });
  });

  it('opens the UI mode', () => {
    expect(uiInvocation({ env: 'int' })).toEqual({ args: ['test', '--ui'], env: { TEST_ENV: 'int' } });
  });

  it('records relative to the base URL', () => {
    const environment = defineEnvironment({
      ai: 'auto',
      name: 'int',
      baseUrl: 'https://app.example.com/banking',
    });
    expect(codegenUrl(environment)).toBe('https://app.example.com/banking/');
    expect(codegenUrl(environment, '/depot')).toBe('https://app.example.com/banking/depot');
    expect(codegenUrl(environment, 'https://other.example.com/')).toBe('https://other.example.com/');
  });

  it('prints the command line of a wizard run', () => {
    expect(commandLine(['web', 'api'], { env: 'int', tags: ['@smoke,@a11y'], lastFailed: true })).toBe(
      'cova run -p web,api --stage int --tag @smoke,@a11y --last-failed',
    );
  });
});

describe('completion', () => {
  const context: CompletionContext = {
    projects: () => ['comdirect-web', 'protrader'],
    environments: async () => ['dev', 'int', 'abn', 'prod'],
    tags: () => ['@smoke', '@a11y'],
    specs: () => ['spec/web/home.spec.ts'],
  };

  it('completes commands, options and values', async () => {
    expect(await complete(['r'], context)).toEqual(['run', 'report', 'results', 'record']);
    expect(await complete(['run', '--e'], context)).toEqual(['--exclude-tag']);
    expect(await complete(['run', '-s', 'i'], context)).toEqual(['int']);
    expect(await complete(['run', '-p', 'pro'], context)).toEqual(['protrader']);
    expect(await complete(['run', '--stage', 'int,a'], context)).toEqual(['int,abn']);
    expect(await complete(['run', '--tag', '@'], context)).toEqual(['@smoke', '@a11y']);
    expect(await complete(['run', '--tag', 'sm'], context)).toEqual(['smoke']);
    expect(await complete(['run', '--tag', 'smoke,'], context)).toEqual(['smoke,smoke', 'smoke,a11y']);
    expect(await complete(['new', ''], context)).toEqual(['project', 'stage', 'spec']);
    expect(await complete(['new', 'spec', 'a'], context)).toEqual(['api', 'a11y']);
    expect(await complete(['debug', ''], context)).toEqual(['spec/web/home.spec.ts']);
    expect(await complete(['completion', 'p'], context)).toEqual(['powershell']);
  });

  it('finds literal tags in specs', () => {
    write(
      'spec/web/a.spec.ts',
      "it('x', { tag: ['@smoke', \"@prod-safe\"] }, () => {}); const mail = 'a@b.de';",
    );
    expect(scanTags(dir).sort()).toEqual(['@prod-safe', '@smoke']);
  });

  it('provides scripts for PowerShell and bash', () => {
    expect(completionScript('powershell')).toContain('Register-ArgumentCompleter -Native -CommandName cova');
    expect(completionScript('bash')).toContain('complete -o default -F _cova_complete cova\n');
    expect(completionScript('powershell')).not.toMatch(/\bvk\b/);
    expect(() => completionScript('fish')).toThrow(/Unknown shell/);
  });
});

describe('run banner', () => {
  const environment = (databases: Record<string, unknown> = {}) =>
    defineEnvironment({ ai: 'auto', name: 'int', baseUrl: 'https://int.example', databases } as never);

  it('names the database by service, or by alias when the connect string is a secret', () => {
    const database = { user: 'u', password: secret('DB_PASSWORD') };
    expect(databaseLabel(environment({ main: { ...database, connectString: 'db.int:1521/T00' } }))).toBe(
      'T00',
    );
    expect(databaseLabel(environment({ main: { ...database, connectString: secret('DB_CONNECT') } }))).toBe(
      'main',
    );
    expect(databaseLabel(environment())).toBeUndefined();
  });

  it('shows stage, database, browser mode and trace', () => {
    const env = environment({
      main: { connectString: 'db.int:1521/T00', user: 'u', password: secret('DB_PASSWORD') },
    });
    expect(runReadout({ environments: [env] })).toEqual([
      'STAGE: int | DB: T00',
      'MODE: headless | TRACE: on-first-retry',
    ]);
    expect(runReadout({ environments: [env], extraArgs: ['--headed', '--trace', 'on'] })[1]).toBe(
      'MODE: headed | TRACE: on',
    );
    expect(runReadout({ environments: [], headed: true, extraArgs: ['--trace=retain-on-failure'] })).toEqual([
      'STAGE: – | DB: –',
      'MODE: headed | TRACE: retain-on-failure',
    ]);
  });

  it('speaks with one voice', () => {
    expect(voice.problems(1)).toBe('1 problem detected.');
    expect(voice.problems(3)).toBe('3 problems detected.');
  });
});
