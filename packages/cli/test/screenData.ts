import { defineEnvironment, type EnvironmentDefinition } from '@comdirect-qa/cova-core';

import type { ProjectOverview, TestCase } from '../src/commands/list.js';
import type { RunSummary } from '../src/commands/summary.js';
import type { RunRecord } from '../src/tui/results/model.js';
import type { ProjectInfo } from '../src/workspace.js';

export const shop: ProjectInfo = { name: 'shop', root: '/repo/projects/shop', description: 'the shop' };
export const bank: ProjectInfo = { name: 'bank', root: '/repo/projects/bank' };

export const env = (
  name: string,
  extra: Partial<Parameters<typeof defineEnvironment>[0]> = {},
): EnvironmentDefinition =>
  defineEnvironment({
    ai: extra.production ? 'blocked' : 'auto',
    name,
    baseUrl: `https://${name}.example.com/`,
    headers: {},
    timeouts: {},
    excludeTags: [],
    onlyTags: [],
    features: {},
    vars: {},
    ...extra,
  });

export const testCase = (file: string, line: number, tags: string[] = []): TestCase => ({
  file,
  line,
  title: `Suite › test ${line}`,
  tags,
  projects: ['int-chromium', 'int-firefox', 'prod-chromium', 'prod-firefox'],
});

export const overview: ProjectOverview = {
  project: shop,
  environments: [
    env('int', { description: 'integration' }),
    env('prod', { production: true, onlyTags: ['@prod-safe'] }),
  ],
  browsers: ['chromium', 'firefox'],
  catalog: {
    tests: [
      testCase('web/cart.spec.ts', 9, ['@smoke']),
      testCase('web/cart.spec.ts', 20),
      testCase('web/login.spec.ts', 8, ['@smoke', '@prod-safe']),
    ],
    projects: ['int-chromium', 'int-firefox', 'prod-chromium', 'prod-firefox'],
  },
};

export const summary = (overrides: Partial<RunSummary> = {}): RunSummary => ({
  passed: 8,
  failed: 0,
  flaky: 0,
  skipped: 0,
  duration: 6200,
  projects: {},
  failures: [],
  flakes: [],
  ...overrides,
});

export const redRun: RunRecord = {
  project: shop,
  stage: 'int',
  finished: Date.now() - 5 * 60_000,
  summary: summary({
    failed: 1,
    flaky: 1,
    failures: [
      {
        title: 'Cart › adds a product',
        location: 'web/cart.spec.ts:9',
        project: 'int-chromium',
        error: 'Expected 1 item, got 0',
        trace: '/repo/projects/shop/target/int/trace.zip',
      },
    ],
    flakes: [
      { title: 'Login › logs in', location: 'web/login.spec.ts:8', project: 'int-firefox', error: 'Timeout' },
    ],
  }),
  reports: { serenity: true, playwright: true },
};

export const greenRun: RunRecord = {
  project: bank,
  stage: 'int',
  finished: Date.now() - 60 * 60_000,
  summary: summary(),
  reports: { serenity: true, playwright: false },
};
