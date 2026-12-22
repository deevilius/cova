import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { complete, type CompletionContext } from '../src/commands/completion.js';
import { docTopics, resolveDocFile, topicPage } from '../src/commands/docs.js';
import { collectReports, overviewPage } from '../src/commands/report.js';
import { listStageReports, stagePaths } from '../src/commands/run.js';
import { formatSummary, readSummary } from '../src/commands/summary.js';
import { stripAnsi } from '../src/ui/theme.js';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-reports-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Writes a fake Serenity/JS report of a stage, modified at `time` (ms epoch). */
function fakeReport(root: string, stage: string, time: number, totals = { passed: 3, failed: 0 }) {
  const report = stagePaths(root, stage).serenityReport;
  fs.mkdirSync(path.join(report, 'test-runs', '1'), { recursive: true });
  fs.writeFileSync(path.join(report, 'index.html'), `<html>${stage}</html>`);
  fs.writeFileSync(
    path.join(report, 'summary.json'),
    JSON.stringify({
      runs: 4,
      latestRun: { label: '#42', totals },
      scores: { passRate: totals.failed ? 75 : 100 },
      consistency: { flaky: [{}] },
    }),
  );
  fs.utimesSync(path.join(report, 'index.html'), time / 1000, time / 1000);
}

const verdict = { kind: 'unclear', reason: 'read the trace' } as const;

describe('stage reports', () => {
  it('lists the reports of a project per stage, most recent first', () => {
    fakeReport(dir, 'int', 1_000_000);
    fakeReport(dir, 'abn', 2_000_000);
    fs.mkdirSync(path.join(dir, 'target', '.cova'), { recursive: true });

    expect(listStageReports(dir).map((report) => report.stage)).toEqual(['abn', 'int']);
    expect(listStageReports(dir, 'playwright')).toEqual([]);
    expect(listStageReports(path.join(dir, 'missing'))).toEqual([]);
  });

  it('reads the run summary of a stage', () => {
    const file = stagePaths(dir, 'int').results;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({
        stats: { duration: 10, expected: 1, unexpected: 0, flaky: 0, skipped: 0 },
        suites: [],
      }),
    );

    expect(readSummary(dir, 'int')?.duration).toBe(10);
    expect(readSummary(dir, 'abn')).toBeUndefined();
  });

  it('points the hints of the result box to the stage', () => {
    const box = stripAnsi(
      formatSummary(
        {
          passed: 0,
          failed: 1,
          flaky: 0,
          skipped: 0,
          duration: 1,
          projects: {},
          failures: [
            { title: 't', location: 'spec/a.spec.ts:1', project: 'int-chromium', error: 'boom', verdict },
          ],
          flakes: [],
        },
        { stage: 'int' },
      ),
    );

    expect(box).toContain('cova report --stage int');
    expect(box).toContain('cova run --stage int --last-failed');
    expect(box).toContain('cova ai heal');
    expect(box).toContain('cova docs reports');
  });

  it('names the project in the hints, so they also work at the repository root', () => {
    const box = stripAnsi(
      formatSummary(
        {
          passed: 0,
          failed: 1,
          flaky: 0,
          skipped: 0,
          duration: 1,
          projects: {},
          failures: [
            { title: 't', location: 'spec/a.spec.ts:1', project: 'local-chromium', error: 'boom', verdict },
          ],
          flakes: [],
        },
        { stage: 'local', project: 'saucedemo' },
      ),
    );

    expect(box).toContain('cova report -p saucedemo --stage local');
    expect(box).toContain('cova report -p saucedemo --stage local --playwright');
    expect(box).toContain('cova run -p saucedemo --stage local --last-failed');
    expect(box).toContain('cova debug <spec>:<line> -p saucedemo --stage local');
  });
});

describe('cova report --collect', () => {
  it('copies every project × stage and writes an overview without JavaScript', () => {
    const shop = path.join(dir, 'projects', 'shop');
    const api = path.join(dir, 'projects', 'api');
    fakeReport(shop, 'int', 1_000_000, { passed: 3, failed: 1 });
    fakeReport(shop, 'abn', 1_000_000);
    fakeReport(api, 'int', 1_000_000);

    const out = path.join(dir, 'reports');
    const collected = collectReports(
      [
        { name: 'shop', root: shop },
        { name: 'api', root: api },
        { name: 'empty', root: path.join(dir, 'projects', 'empty') },
      ],
      out,
    );

    expect(collected.map((report) => `${report.project}/${report.stage}`)).toEqual([
      'shop/abn',
      'shop/int',
      'api/int',
    ]);
    expect(fs.readFileSync(path.join(out, 'shop', 'int', 'index.html'), 'utf8')).toContain('int');
    expect(fs.existsSync(path.join(out, 'shop', 'int', 'test-runs', '1'))).toBe(true);

    const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    expect(html).not.toContain('<script');
    expect(html).toContain('href="shop/int/index.html"');
    expect(html).toContain('1 failed');
    expect(html).toContain('1 flaky');
    expect(html).toContain('4 runs in history');
  });

  it('escapes names and says when there is nothing to show', () => {
    expect(overviewPage([{ project: '<b>', stage: 'int', link: 'x/int/index.html' }])).toContain(
      '&#60;b&#62;',
    );
    expect(overviewPage([])).toContain('No reports found');
  });
});

describe('cova docs', () => {
  beforeEach(() => {
    fs.mkdirSync(path.join(dir, 'guide'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), 'home');
    fs.writeFileSync(path.join(dir, 'guide', 'reports.html'), 'reports');
    fs.writeFileSync(path.join(dir, 'guide', 'database.html'), 'db');
  });

  it('maps topics to pages', () => {
    expect(topicPage(dir, undefined)).toBe('');
    expect(topicPage(dir, 'reports')).toBe(docTopics.reports!.page);
    expect(topicPage(dir, 'SECRETS')).toBe('guide/environments#secrets');
    expect(topicPage(dir, 'database.md')).toBe('guide/database');
    expect(topicPage(dir, 'nothing')).toBeUndefined();
  });

  it('resolves clean URLs and never leaves the docs folder', () => {
    expect(resolveDocFile(dir, '/')).toBe(path.join(dir, 'index.html'));
    expect(resolveDocFile(dir, '/guide/reports')).toBe(path.join(dir, 'guide', 'reports.html'));
    expect(resolveDocFile(dir, '/guide/reports?x=1#top')).toBe(path.join(dir, 'guide', 'reports.html'));
    expect(resolveDocFile(dir, '/../secret')).toBeUndefined();
    expect(resolveDocFile(dir, '/%2e%2e/secret')).toBeUndefined();
    expect(resolveDocFile(dir, '/%E0%A4%A')).toBeUndefined();
  });

  it('completes topics', async () => {
    const context: CompletionContext = {
      projects: () => [],
      environments: async () => [],
      tags: () => [],
      specs: () => [],
    };
    expect(await complete(['docs', 'rep'], context)).toEqual(['reports']);
    expect(await complete(['report', '--c'], context)).toEqual(['--collect']);
  });
});
