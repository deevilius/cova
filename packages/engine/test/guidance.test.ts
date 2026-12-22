import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { defineEnvironment, withEnvironmentPattern } from '@comdirect-qa/cova-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectOverview } from '../src/commands/list.js';
import { CliError } from '../src/output.js';
import { confirmProduction } from '../src/ui/guard.js';
import { readMemory, writeMemory } from '../src/ui/memory.js';
import { previewRun } from '../src/ui/preview.js';
import { stripAnsi } from '../src/ui/theme.js';
import { formatPreview } from '../src/ui/preview.js';

const local = defineEnvironment({ ai: 'auto', name: 'local', baseUrl: 'https://shop.example.com/' });
const prod = defineEnvironment({
  ai: 'blocked',
  name: 'prod',
  baseUrl: 'https://shop.example.com/',
  production: true,
  onlyTags: ['@prod-safe'],
});

const overview: ProjectOverview = {
  project: { name: 'shop', root: '/shop' },
  environments: [local, prod],
  browsers: ['chromium', 'firefox'],
  catalog: {
    projects: ['local-chromium', 'local-firefox', 'local-api', 'prod-chromium', 'prod-firefox', 'prod-api'],
    tests: [
      {
        file: 'a',
        line: 1,
        title: 'home',
        tags: ['@smoke', '@prod-safe'],
        projects: ['local-chromium', 'local-firefox', 'prod-chromium', 'prod-firefox'],
      },
      {
        file: 'b',
        line: 1,
        title: 'cart',
        tags: ['@regression'],
        projects: ['local-chromium', 'local-firefox', 'prod-chromium', 'prod-firefox'],
      },
      { file: 'c', line: 1, title: 'api', tags: ['@smoke'], projects: ['local-api', 'prod-api'] },
    ],
  },
};

describe('previewRun', () => {
  it('counts the tests per stage after tags, browsers and the stage rules', () => {
    expect(
      previewRun([overview], { env: 'all' }).map(({ stage, tests, runs }) => ({ stage, tests, runs })),
    ).toEqual([
      { stage: 'local', tests: 3, runs: 5 },
      { stage: 'prod', tests: 1, runs: 2 },
    ]);
    expect(previewRun([overview], { browsers: 'chromium', tags: ['smoke'] })[0]).toMatchObject({
      stage: 'local',
      browsers: ['chromium'],
      tests: 2,
      runs: 2,
    });
    expect(previewRun([overview], { excludeTags: ['@smoke'] })[0]!.tests).toBe(1);
  });

  it('counts the tests of a stage that is not listed but known by its name', () => {
    const environments = withEnvironmentPattern([local], {
      names: ['test21'],
      label: 'testxx',
      create: (name) => ({ ...local, name }),
    });
    expect(previewRun([{ ...overview, environments }], { env: 'test21' })).toMatchObject([
      { stage: 'test21', tests: 3, runs: 5 },
    ]);
  });

  it('marks production and empty selections', () => {
    const rows = previewRun([overview], { env: 'prod', tags: ['@regression'] });
    expect(rows[0]).toMatchObject({ production: true, tests: 0 });
    expect(stripAnsi(formatPreview(rows, { tags: ['@regression'] })[0]!)).toBe(
      '▲ shop · prod (production) · chromium,firefox → 0 tests',
    );
  });

  it('suggests the stage that was meant', () => {
    expect(() => previewRun([overview], { env: 'lcoal' })).toThrow(/Did you mean "local"\?/);
  });
});

describe('confirmProduction', () => {
  beforeEach(() => vi.spyOn(console, 'log').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  it('lets everything else pass without asking', async () => {
    expect(await confirmProduction([], { interactive: false })).toBe(true);
  });

  it('needs --allow-production without a terminal', async () => {
    await expect(confirmProduction(['prod'], { interactive: false })).rejects.toThrow(CliError);
    await expect(confirmProduction(['prod'], { interactive: false })).rejects.toThrow(/--allow-production/);
    expect(await confirmProduction(['prod'], { interactive: false, allow: true })).toBe(true);
  });
});

describe('memory of the interactive mode', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-memory-'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ workspaces: ['projects/*'] }));
    fs.mkdirSync(path.join(dir, 'projects', 'shop'), { recursive: true });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('is kept in target/ of the repository, also when written from a project', () => {
    expect(readMemory(dir)).toEqual({});
    writeMemory({ projects: ['shop'], stage: 'local', tags: ['@smoke'] }, path.join(dir, 'projects', 'shop'));
    expect(readMemory(dir)).toEqual({ projects: ['shop'], stage: 'local', tags: ['@smoke'] });
    expect(fs.existsSync(path.join(dir, 'target', '.cova', 'last.json'))).toBe(true);
  });
});
