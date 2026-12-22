import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { FullConfig, TestCase, TestResult } from '@playwright/test/reporter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ResultRedactor } from '../src/reporting';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-redactor-'));
  vi.stubEnv('SHOP_PASSWORD', 'open sesame');
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

const reporter = () =>
  new ResultRedactor({
    redact: { variables: ['SHOP_PASSWORD'] },
    resultsFile: path.join(dir, 'results.json'),
  });

describe('ResultRedactor', () => {
  it('takes secrets out of everything Playwright writes to its files', () => {
    const context = path.join(dir, 'error-context.md');
    fs.writeFileSync(context, '- textbox "PIN": open sesame');
    const error = () => ({
      message: 'open sesame is wrong',
      stack: 'at open sesame',
      snippet: 'login("open sesame")',
      location: { file: 'a.spec.ts', line: 1, column: 1 },
      cause: { message: 'token=abc123' },
    });
    const test = { annotations: [{ type: 'note', description: 'open sesame' }, { type: 'slow' }] };
    const result = {
      error: error(),
      errors: [error()],
      stdout: ['open sesame', Buffer.from('open sesame')],
      stderr: ['Bearer abcdef123456'],
      steps: [
        { title: 'Fill "open sesame"', steps: [{ title: 'inner open sesame', error: error(), steps: [] }] },
      ],
      attachments: [
        {
          name: 'data',
          contentType: 'application/json',
          body: Buffer.from('{"password":"x1","user":"pat"}'),
        },
        { name: 'context', contentType: 'text/markdown', path: context },
        { name: 'gone', contentType: 'text/plain', path: path.join(dir, 'gone.txt') },
        { name: 'picture', contentType: 'image/png', body: Buffer.from('open sesame') },
      ],
    };
    reporter().onTestEnd(test as unknown as TestCase, result as unknown as TestResult);

    expect(result.errors[0]).toMatchObject({
      message: '*** is wrong',
      stack: 'at ***',
      snippet: 'login("***")',
      location: { file: 'a.spec.ts' },
      cause: { message: 'token=***' },
    });
    expect(result.error.message).toBe('*** is wrong');
    expect(result.stdout.map(String)).toEqual(['***', '***']);
    expect(result.stderr).toEqual(['Bearer ***']);
    expect(result.steps[0]).toMatchObject({ title: 'Fill "***"', steps: [{ title: 'inner ***' }] });
    expect(test.annotations[0]!.description).toBe('***');
    expect(String(result.attachments[0]!.body)).toBe('{"password":"***","user":"pat"}');
    expect(fs.readFileSync(context, 'utf8')).toBe('- textbox "PIN": ***');
    expect(String(result.attachments[3]!.body)).toBe('open sesame');
  });

  it('cleans errors outside of a test and keeps the terminal to the other reporters', () => {
    const error = { message: 'open sesame' };
    reporter().onError(error);
    expect(error.message).toBe('***');
    expect(reporter().printsToStdio()).toBe(false);
  });

  it('leaves the environments with their passwords out of results.json', () => {
    const file = path.join(dir, 'results.json');
    reporter().onEnd();
    expect(fs.existsSync(file)).toBe(false);
    const use = { environment: { credentials: { pat: { password: { $plaintext: 'open sesame' } } } } };
    fs.writeFileSync(
      file,
      JSON.stringify({
        config: { projects: [{ name: 'int', use }], filteredProjects: [{ name: 'int', use }] },
        suites: [],
      }),
    );
    reporter().onEnd();
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({
      config: { projects: [{ name: 'int' }], filteredProjects: [{ name: 'int' }] },
      suites: [],
    });
    new ResultRedactor().onEnd();
  });

  it('cleans the raw events of the Serenity/JS reporter at the end of the run', () => {
    const file = path.join(dir, 'serenity', 'test-1', 'events.ndjson');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"name":"starts"}\n{"name":"equals open sesame"}\n');
    const redactor = reporter();
    redactor.onBegin({ projects: [{ outputDir: dir }, { outputDir: path.join(dir, 'none') }] } as FullConfig);
    redactor.onEnd();
    expect(fs.readFileSync(file, 'utf8')).toBe('{"name":"starts"}\n{"name":"equals ***"}\n');
  });
});
