import type { FullConfig, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import { afterEach, describe, expect, it } from 'vitest';

import { type CovaRunEvent, CovaEventReporter, defineCovaConfig, defineEnvironment } from '../src';

const rootDir = '/repo/projects/shop/spec';

function testCase(overrides: Partial<{ outcome: string; retries: number }> = {}): TestCase {
  return {
    id: 't1',
    title: 'lets a customer add products to the cart',
    location: { file: `${rootDir}/web/cart.spec.ts`, line: 12, column: 3 },
    retries: overrides.retries ?? 0,
    parent: { project: () => ({ name: 'int-chromium' }) },
    outcome: () => overrides.outcome ?? 'expected',
  } as unknown as TestCase;
}

const result = (overrides: Partial<TestResult>): TestResult =>
  ({ retry: 0, status: 'passed', duration: 1200, errors: [], ...overrides }) as TestResult;

const projectSuite = (name: string, tests: number) => ({
  title: name,
  project: () => ({ name }),
  allTests: () => Array.from({ length: tests }, () => testCase()),
});

function reporter(options: { values?: string[] } = {}) {
  const events: CovaRunEvent[] = [];
  const instance = new CovaEventReporter({ send: (event) => events.push(event), redact: options });
  instance.onBegin(
    { rootDir, workers: 2 } as unknown as FullConfig,
    {
      allTests: () => [testCase(), testCase(), testCase()],
      suites: [projectSuite('int-chromium', 2), projectSuite('int-api', 1)],
    } as unknown as Suite,
  );
  return { instance, events };
}

describe('CovaEventReporter', () => {
  it('announces the run with the number of tests per Playwright project', () => {
    const { events, instance } = reporter();
    expect(events[0]).toEqual({
      type: 'begin',
      total: 3,
      projects: [
        { name: 'int-chromium', total: 2 },
        { name: 'int-api', total: 1 },
      ],
      workers: 2,
    });
    expect(instance.printsToStdio()).toBe(false);
  });

  it('reports a test with its spec location relative to the test directory', () => {
    const { events, instance } = reporter();
    instance.onTestBegin(testCase(), result({}));
    instance.onTestEnd(testCase(), result({ status: 'passed' }));
    expect(events[1]).toEqual({
      type: 'testBegin',
      id: 't1',
      title: 'lets a customer add products to the cart',
      location: 'web/cart.spec.ts:12',
      project: 'int-chromium',
      retry: 0,
    });
    expect(events[2]).toMatchObject({
      type: 'testEnd',
      status: 'passed',
      outcome: 'passed',
      willRetry: false,
    });
  });

  it('names the library test cases a test is linked to', () => {
    const { events, instance } = reporter();
    const linked = {
      ...testCase(),
      annotations: [
        { type: 'issue', description: 'SHOP-1' },
        { type: 'test-case', description: 'SHOP-TC-0001' },
      ],
    } as unknown as TestCase;
    instance.onTestBegin(linked, result({}));
    instance.onTestEnd(linked, result({ status: 'passed' }));
    expect(events[1]).toMatchObject({ type: 'testBegin', testCases: ['SHOP-TC-0001'] });
    expect(events[2]).toMatchObject({ type: 'testEnd', testCases: ['SHOP-TC-0001'] });
  });

  it('marks a failed attempt that will be retried, and redacts and shortens its error', () => {
    const { events, instance } = reporter({ values: ['geheim-123'] });
    const message = `\u001b[31mExpected login to work\u001b[39m with password geheim-123\n${'line\n'.repeat(30)}`;
    instance.onTestEnd(
      testCase({ outcome: 'unexpected', retries: 2 }),
      result({ status: 'failed', errors: [{ message }] }),
    );
    const end = events.at(-1) as Extract<CovaRunEvent, { type: 'testEnd' }>;
    expect(end.willRetry).toBe(true);
    expect(end.outcome).toBe('failed');
    expect(end.error).toContain('Expected login to work with password ***');
    expect(end.error).not.toContain('geheim-123');
    expect(end.error!.split('\n')).toHaveLength(12);
  });

  it('reports flaky tests and the end of the run', () => {
    const { events, instance } = reporter();
    instance.onTestEnd(testCase({ outcome: 'flaky', retries: 1 }), result({ retry: 1, status: 'passed' }));
    instance.onEnd({ status: 'passed', duration: 4000 } as never);
    expect(events.at(-2)).toMatchObject({ outcome: 'flaky', retry: 1, willRetry: false });
    expect(events.at(-1)).toEqual({ type: 'end', status: 'passed', duration: 4000 });
  });
});

describe('defineCovaConfig – live events', () => {
  const environments = [defineEnvironment({ ai: 'auto', name: 'int', baseUrl: 'https://int.example.com/' })];
  const original = { events: process.env.COVA_EVENTS, send: process.send };

  afterEach(() => {
    process.env.COVA_EVENTS = original.events;
    if (original.events === undefined) delete process.env.COVA_EVENTS;
    process.send = original.send;
  });

  const reporters = () =>
    (defineCovaConfig({ environments, rootDir }).reporter as Array<[string, unknown]>).map(([name]) => name);

  it('adds the event reporter only when cova asks for it over an IPC channel', () => {
    delete process.env.COVA_EVENTS;
    expect(reporters().some((name) => name.includes('CovaEventReporter'))).toBe(false);

    process.env.COVA_EVENTS = 'ipc';
    process.send = undefined;
    expect(reporters().some((name) => name.includes('CovaEventReporter'))).toBe(false);

    process.send = (() => true) as NodeJS.Process['send'];
    expect(reporters().some((name) => name.includes('CovaEventReporter'))).toBe(true);
  });
});
