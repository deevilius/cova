import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { EnvironmentDefinition } from '@comdirect-qa/cova-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { optionalString, requiredString, stringList } from '../src/http.js';
import {
  isInside,
  normalizeTag,
  parseCreateRequest,
  parseRunRequest,
  parseTracePath,
} from '../src/requests.js';
import { overviewInfo, runOptionsOf } from '../src/services.js';
import { TaskBusy, TaskRunner } from '../src/tasks.js';

const environments = [
  { name: 'local', baseUrl: 'http://localhost/' },
  { name: 'prod', baseUrl: 'https://example.com/', production: true },
] as unknown as EnvironmentDefinition[];

describe('parseRunRequest', () => {
  it('reads stage, browsers, tags and a target', () => {
    expect(
      parseRunRequest(
        {
          stage: 'local',
          browsers: ['chromium'],
          tags: ['smoke', '@a11y'],
          lastFailed: true,
          target: 'spec\\web\\cart.spec.ts:12',
        },
        'saucedemo',
        environments,
      ),
    ).toEqual({
      project: 'saucedemo',
      stage: 'local',
      browsers: ['chromium'],
      tags: ['@smoke', '@a11y'],
      excludeTags: [],
      domains: [],
      lastFailed: true,
      target: 'spec/web/cart.spec.ts:12',
    });
  });

  it('asks to confirm a production stage by its name', () => {
    expect(() => parseRunRequest({ stage: 'prod' }, 'p', environments)).toThrow(
      expect.objectContaining({ status: 409, extra: { production: 'prod' } }),
    );
    expect(() => parseRunRequest({ stage: 'prod', confirm: 'yes' }, 'p', environments)).toThrow(
      expect.objectContaining({ status: 409 }),
    );
    expect(parseRunRequest({ stage: 'prod', confirm: 'prod' }, 'p', environments).stage).toBe('prod');
  });

  it('refuses unknown stages and anything that is not a name or a spec', () => {
    expect(() => parseRunRequest({ stage: 'nope' }, 'p', environments)).toThrow(
      expect.objectContaining({ status: 404 }),
    );
    expect(() => parseRunRequest({}, 'p', environments)).toThrow(expect.objectContaining({ status: 400 }));
    for (const body of [
      { browsers: ['--headed'] },
      { tags: ['a b'] },
      { excludeTags: ['$(x)'] },
      { target: 'spec/../../etc/passwd.spec.ts' },
      { target: '/etc/x.spec.ts' },
      { target: 'spec/web/cart.ts' },
      { browsers: 'chromium' },
    ]) {
      expect(() => parseRunRequest({ stage: 'local', ...body }, 'p', environments)).toThrow(
        expect.objectContaining({ status: 400 }),
      );
    }
  });

  it('reads several spec targets', () => {
    expect(
      parseRunRequest(
        { stage: 'local', targets: ['spec/web/a.spec.ts', 'spec\\api\\b.spec.ts'] },
        'p',
        environments,
      ).targets,
    ).toEqual(['spec/web/a.spec.ts', 'spec/api/b.spec.ts']);
    expect(() =>
      parseRunRequest({ stage: 'local', targets: ['spec/../x.spec.ts'] }, 'p', environments),
    ).toThrow(expect.objectContaining({ status: 400 }));
    expect(() =>
      parseRunRequest(
        { stage: 'local', targets: Array.from({ length: 51 }, (_, i) => `spec/a${i}.spec.ts`) },
        'p',
        environments,
      ),
    ).toThrow(/At most 50/);
    expect(
      runOptionsOf({
        project: 'p',
        stage: 'local',
        browsers: [],
        tags: [],
        excludeTags: [],
        domains: [],
        lastFailed: false,
        targets: ['spec/a.spec.ts', 'spec/b.spec.ts'],
      }).extraArgs,
    ).toEqual(['spec/a.spec.ts', 'spec/b.spec.ts']);
  });

  it('reads domains, but not together with specs', () => {
    const request = parseRunRequest({ stage: 'local', domains: ['trading'] }, 'p', environments);
    expect(runOptionsOf(request)).toEqual({ env: 'local', domains: ['trading'] });
    for (const body of [
      { domains: ['a|b'] },
      { domains: ['trading'], target: 'spec/web/a.spec.ts' },
      { domains: ['trading'], targets: ['spec/web/a.spec.ts'] },
    ]) {
      expect(() => parseRunRequest({ stage: 'local', ...body }, 'p', environments)).toThrow(
        expect.objectContaining({ status: 400 }),
      );
    }
  });

  it('normalizes tags', () => {
    expect(normalizeTag('smoke')).toBe('@smoke');
    expect(normalizeTag('@smoke')).toBe('@smoke');
  });
});

describe('parseTracePath', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-trace-'));
  fs.mkdirSync(path.join(root, 'target', 'local'), { recursive: true });
  fs.writeFileSync(path.join(root, 'target', 'local', 'trace.zip'), '');
  fs.writeFileSync(path.join(root, 'secret.zip'), '');

  it('accepts an existing zip below target/ only', () => {
    expect(parseTracePath(root, 'local/trace.zip')).toBe(path.join(root, 'target', 'local', 'trace.zip'));
    expect(parseTracePath(root, path.join(root, 'target', 'local', 'trace.zip'))).toContain('trace.zip');
    expect(() => parseTracePath(root, '../secret.zip')).toThrow(expect.objectContaining({ status: 404 }));
    expect(() => parseTracePath(root, 'local/gone.zip')).toThrow(expect.objectContaining({ status: 404 }));
    expect(() => parseTracePath(root, 'local/trace.txt')).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseTracePath(root, 42)).toThrow(expect.objectContaining({ status: 400 }));
  });

  it('knows what is inside a folder', () => {
    expect(isInside(root, 'a/b')).toBe(true);
    expect(isInside(root, '../x')).toBe(false);
    expect(isInside(root, root)).toBe(true);
  });
});

describe('parseCreateRequest', () => {
  it('reads specs, stages and projects', () => {
    expect(parseCreateRequest({ kind: 'spec', project: 'p', specKind: 'web', name: 'cart' })).toEqual({
      kind: 'spec',
      project: 'p',
      specKind: 'web',
      name: 'cart',
    });
    expect(
      parseCreateRequest({
        kind: 'stage',
        project: 'p',
        name: 'test',
        baseUrl: 'https://x/',
        withDatabase: true,
      }),
    ).toMatchObject({ kind: 'stage', withDatabase: true });
    expect(parseCreateRequest({ kind: 'project', name: 'shop' })).toMatchObject({
      kind: 'project',
      name: 'shop',
    });
  });

  it('refuses unknown kinds and bad names', () => {
    expect(() => parseCreateRequest({ kind: 'spec', project: 'p', specKind: 'x', name: 'n' })).toThrow(
      /Spec kinds/,
    );
    expect(() => parseCreateRequest({ kind: 'project', name: '../evil' })).toThrow(/lowercase/);
    expect(() => parseCreateRequest({ kind: 'page' })).toThrow(/Choose spec/);
  });
});

describe('request fields', () => {
  it('reads strings and lists', () => {
    expect(requiredString({ a: ' x ' }, 'a')).toBe('x');
    expect(() => requiredString({ a: ' ' }, 'a')).toThrow(/missing/);
    expect(optionalString({}, 'a')).toBeUndefined();
    expect(optionalString({ a: '  ' }, 'a')).toBeUndefined();
    expect(() => optionalString({ a: 1 }, 'a')).toThrow(/text/);
    expect(stringList({ a: [' x ', ''] }, 'a')).toEqual(['x']);
    expect(stringList({}, 'a')).toEqual([]);
    expect(() => stringList({ a: [1] }, 'a')).toThrow(/list/);
  });
});

describe('runOptionsOf', () => {
  it('turns a request into the options of cova run', () => {
    expect(
      runOptionsOf({
        project: 'p',
        stage: 'local',
        browsers: ['chromium', 'firefox'],
        tags: ['@smoke'],
        excludeTags: ['@slow'],
        domains: [],
        lastFailed: true,
        target: 'spec/web/a.spec.ts:3',
      }),
    ).toEqual({
      env: 'local',
      browsers: 'chromium,firefox',
      tags: ['@smoke'],
      excludeTags: ['@slow'],
      lastFailed: true,
      extraArgs: ['spec/web/a.spec.ts:3'],
    });
    expect(
      runOptionsOf({
        project: 'p',
        stage: 'local',
        browsers: [],
        tags: [],
        excludeTags: [],
        domains: [],
        lastFailed: false,
      }),
    ).toEqual({ env: 'local' });
  });

  it('describes the tests of a project for the browser', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-overview-'));
    fs.mkdirSync(path.join(root, 'qa/library'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'qa/library/capabilities.yml'),
      'prefix: P\ndomains:\n  banking:\n    capabilities:\n      cards:\n        title: Karten\n' +
        '  trading:\n    title: Handel\n    capabilities:\n      orders:\n        title: Orders\n',
    );
    const test = {
      file: 'web/trading/a.spec.ts',
      line: 3,
      title: 'A',
      tags: ['@smoke'],
      projects: ['local-chromium'],
    };
    expect(
      overviewInfo({
        project: { name: 'p', root },
        browsers: ['chromium'],
        catalog: { tests: [test, { ...test, line: 9 }] },
      } as never),
    ).toEqual({
      project: 'p',
      root,
      browsers: ['chromium'],
      tags: [{ tag: '@smoke', count: 2 }],
      domains: [{ name: 'trading', title: 'Handel', count: 2 }],
      tests: [test, { ...test, line: 9 }],
    });
  });
});

describe('TaskRunner', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs one task, publishes its live state and its end', async () => {
    vi.useFakeTimers();
    const published: Array<{ task?: { status: string; exitCode?: number }; dashboard: { log: string[] } }> =
      [];
    const runner = new TaskRunner((_type, data) => published.push(data as never), 100);
    let finish!: (code: number) => void;

    const task = runner.start({ kind: 'run', title: 'Run p · local', project: 'p' }, (board) => {
      board.beginRun('p', 'local');
      board.output('\u001b[32mRunning 2 tests\u001b[39m\n');
      return new Promise<number>((resolve) => (finish = resolve));
    });
    expect(task).toMatchObject({ id: 1, status: 'running' });
    expect(published).toHaveLength(1);
    expect(() => runner.start({ kind: 'run', title: 'again', project: 'p' }, async () => 0)).toThrow(
      TaskBusy,
    );

    vi.advanceTimersByTime(100);
    expect(published).toHaveLength(2);
    expect(published[1]!.dashboard.log).toEqual(['Running 2 tests']);

    finish(1);
    await vi.waitFor(() => expect(runner.snapshot().task?.status).toBe('done'));
    expect(runner.snapshot().task).toMatchObject({ exitCode: 1 });
    expect(runner.running).toBeUndefined();
    expect(published.at(-1)!.task).toMatchObject({ status: 'done' });
    expect(runner.stop()).toBe(false);
    runner.dispose();
  });

  it('stops a task and records a crash', async () => {
    const runner = new TaskRunner(() => {}, 10);
    runner.start(
      { kind: 'run', title: 'long', project: 'p' },
      (_board, signal) => new Promise((resolve) => signal.addEventListener('abort', () => resolve(130))),
    );
    expect(runner.stop()).toBe(true);
    await vi.waitFor(() => expect(runner.snapshot().task?.status).toBe('stopped'));

    runner.start({ kind: 'debug', title: 'crash', project: 'p' }, () =>
      Promise.reject(new Error('no browser')),
    );
    await vi.waitFor(() =>
      expect(runner.snapshot().task).toMatchObject({ status: 'failed', error: 'no browser', id: 2 }),
    );
    runner.dispose();
  });
});
