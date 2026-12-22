import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type LibraryCase, renderTestCase } from '../src/commands/library.js';
import { quarantineOf, run } from '../src/commands/run.js';
import { bugDraft, classifyFailure } from '../src/quality/failures.js';
import { duplicateCases, insights, libraryChanges } from '../src/quality/insights.js';
import { quarantine, quarantineProblems, release } from '../src/quality/quarantine.js';
import type { Report } from '../src/quality/results.js';
import {
  historyKey,
  outcomesOf,
  readTestHistory,
  recordTests,
  TEST_HISTORY_FILE,
  unstableTests,
} from '../src/quality/testHistory.js';

let root: string;
const SPEC = 'spec/web/shop/cart/cart.spec.ts';
const ADDS = `${SPEC}#adds a product`;
const now = Date.parse('2026-06-01T10:00:00Z');

beforeEach(() => {
  root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cova-insights-')), 'shop');
  write(SPEC, "it('adds a product', async () => {});\n");
});
afterEach(() => fs.rmSync(path.dirname(root), { recursive: true, force: true }));

function write(file: string, content: string) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
}

describe('classifyFailure', () => {
  it.each([
    ['environment', 'Error: connect ECONNREFUSED 127.0.0.1:443'],
    ['environment', 'Error: page.goto: net::ERR_NAME_NOT_RESOLVED at https://int.example.test/'],
    ['environment', "TimeoutError: page.goto: Timeout 30000ms exceeded.\nnavigating to 'https://int'"],
    [
      'environment',
      'AssertionError: Expected the status to equal 200\nExpected number: 200\nReceived number: 503',
    ],
    ['environment', 'Error: unable to verify the first certificate'],
    ['environment', "browserType.launch: Executable doesn't exist at /ms-playwright"],
    ['environment', 'ORA-12541: TNS:no listener'],
    ['test', "locator.click: Error: strict mode violation: getByRole('button') resolved to 2 elements"],
    ['test', "TimeoutError: locator.click: Timeout 10000ms exceeded.\n  - waiting for locator('#continue')"],
    ['test', "TypeError: Cannot read properties of undefined (reading 'price')"],
    ['test', 'Timeout of 5s has expired while waiting for the message to become visible'],
    ['product', "AssertionError: Expected badge to equal '2'\n\nExpected string: '2'\nReceived string: '1'"],
    ['product', 'AssertionError: Expected status to equal 200\nExpected number: 200\nReceived number: 500'],
    ['unclear', 'something odd'],
    ['unclear', ''],
  ])('judges %s: %s', (kind, message) => {
    const verdict = classifyFailure(message);
    expect(verdict.kind).toBe(kind);
    expect(verdict.reason).not.toBe('');
  });
});

describe('bugDraft', () => {
  const facts = {
    title: 'Cart › adds a product',
    location: `${SPEC}:12`,
    project: 'int-chromium',
    stage: 'int',
    finished: now,
    error: "Expected: '2' {code} password=hunter22 IBAN DE89 3704 0044 0532 0130 00",
  };

  it('has the steps of the library case and no secrets', () => {
    const { summary, description } = bugDraft({
      ...facts,
      testCase: {
        id: 'SHOP-TC-0001',
        title: 'A customer can add a product',
        preconditions: ['logged in'],
        steps: ['Open the shop', 'Add a product'],
        expectedResults: ['the badge shows 2'],
      },
    });
    expect(summary).toBe('[int] A customer can add a product');
    expect(description).toContain('h3. Steps\n# Open the shop\n# Add a product');
    expect(description).toContain('h3. Expected result\n* the badge shows 2');
    expect(description).toContain('Test case SHOP-TC-0001');
    expect(description).not.toContain('hunter22');
    expect(description).not.toContain('3704');
    expect(description.match(/\{code\}/g)).toHaveLength(2);
  });

  it('works for a test without a case', () => {
    const { summary, description } = bugDraft({ ...facts, error: '' });
    expect(summary).toBe('[int] adds a product');
    expect(description).toContain('see the report of the run');
    expect(description).not.toContain('h3. Steps');
  });
});

const report = (...tests: Array<[status: string, title: string, error?: string]>): Report => ({
  suites: [
    {
      specs: tests.map(([status, title, error]) => ({
        title,
        file: 'web/shop/cart/cart.spec.ts',
        tests: [
          { status: status as 'expected', results: [{ error: error ? { message: error } : undefined }] },
        ],
      })),
    },
  ],
});

describe('test history', () => {
  it('keeps one letter per run and test, of several browsers the worst', () => {
    expect(
      Object.fromEntries(
        outcomesOf(
          report(
            ['expected', 'a'],
            ['flaky', 'a'],
            ['unexpected', 'b', 'connect ECONNREFUSED'],
            ['unexpected', 'c', 'boom'],
            ['skipped', 'd'],
          ),
        ),
      ),
    ).toEqual({ [`${SPEC}#a`]: 'l', [`${SPEC}#b`]: 'e', [`${SPEC}#c`]: 'f' });
  });

  it('adds every run, keeps the last 30 and forgets tests nobody runs', () => {
    recordTests(root, 'int');
    expect(readTestHistory(root)).toEqual({});
    const old = historyKey('shop', 'int', `${SPEC}#gone`);
    const key = historyKey('shop', 'int', ADDS);
    write(
      TEST_HISTORY_FILE,
      JSON.stringify({
        [old]: { outcomes: 'p', last: 1 },
        [key]: { outcomes: 'p'.repeat(30), last: Date.now() },
      }),
    );
    write('target/int/results.json', JSON.stringify(report(['flaky', 'adds a product'])));
    recordTests(root, 'int');
    const history = readTestHistory(root);
    expect(Object.keys(history)).toEqual([key]);
    expect(history[key]!.outcomes).toBe(`${'p'.repeat(29)}l`);
    write(TEST_HISTORY_FILE, '[]');
    expect(readTestHistory(root)).toEqual({});
  });

  it('tells unstable from broken, and ignores a stage that was down', () => {
    const history = Object.fromEntries(
      Object.entries({ flaky: 'pppl', jumps: 'pfpf', broken: 'pppff', down: 'pepep', fine: 'pppp' }).map(
        ([name, outcomes]) => [historyKey('shop', 'int', `spec/a.spec.ts#${name}`), { outcomes, last: now }],
      ),
    );
    const unstable = unstableTests(
      { ...history, 'other/int/spec/a.spec.ts#x': { outcomes: 'lll', last: 1 } },
      'shop',
    );
    expect(
      unstable.map(({ test, stage, flaky, changes, rate }) => [test, stage, flaky, changes, rate]),
    ).toEqual([
      ['spec/a.spec.ts#jumps', 'int', 0, 3, 0.5],
      ['spec/a.spec.ts#flaky', 'int', 1, 0, 0.25],
    ]);
  });
});

describe('quarantine of a project', () => {
  it('writes, replaces and ends an entry', () => {
    expect(quarantine(root, { test: ADDS, reason: ' late \n badge ', days: 7, jira: 'SHOP-1' }, now)).toEqual(
      {
        test: ADDS,
        reason: 'late badge',
        until: '2026-06-08',
        jira: 'SHOP-1',
      },
    );
    quarantine(root, { test: ADDS, reason: 'still late', days: 14 }, now);
    const file = path.join(root, 'qa/quarantine.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual([
      { test: ADDS, reason: 'still late', until: '2026-06-15' },
    ]);
    expect(quarantineProblems(root, new Date(now))).toEqual([]);
    release(root, ADDS);
    expect(fs.existsSync(file)).toBe(false);
    expect(() => release(root, ADDS)).toThrow('not in quarantine');
  });

  it('refuses unknown tests, endless times and missing reasons', () => {
    const request = { test: ADDS, reason: 'late', days: 7 };
    expect(() => quarantine(root, { ...request, test: `${SPEC}#other` })).toThrow('There is no test');
    expect(() => quarantine(root, { ...request, test: 'spec/../../secret.spec.ts#x' })).toThrow(
      'There is no test',
    );
    expect(() => quarantine(root, { ...request, reason: ' ' })).toThrow('Say why');
    expect(() => quarantine(root, { ...request, days: 31 })).toThrow('1 to 30 days');
    expect(() => quarantine(root, { ...request, days: Number.NaN })).toThrow('1 to 30 days');
    expect(() => quarantine(root, { ...request, jira: 'later' })).toThrow('Jira key');
  });

  it('reports what is wrong with the file', () => {
    write(
      'qa/quarantine.json',
      JSON.stringify([
        { test: ADDS, reason: 'x', until: '2026-05-01' },
        { test: `${SPEC}#gone`, reason: 'x', until: '2026-12-31' },
      ]),
    );
    expect(
      quarantineProblems(root, new Date(now)).map(({ level, message }) => `${level}: ${message}`),
    ).toEqual([
      `warning: ${ADDS} runs again since 2026-05-01 – remove the entry`,
      `error: ${SPEC}#gone does not exist – remove it`,
      `error: ${SPEC}#gone: at most 30 days, not until 2026-12-31`,
    ]);
    write('qa/quarantine.json', '{');
    expect(quarantineProblems(root)[0]!.message).toContain('not valid JSON');
    expect(() => quarantineOf(root)).toThrow('not valid JSON');
  });

  it('has nothing to run without an entry', async () => {
    write('package.json', '{"type":"commonjs"}');
    write(
      'environments/index.ts',
      "module.exports = { environments: [{ name: 'int', baseUrl: 'https://int.example.test' }] };",
    );
    await expect(run(root, { quarantined: true })).rejects.toThrow('No test of shop is in quarantine');
  });
});

describe('insights', () => {
  const testCase = (fields: Partial<LibraryCase>): Omit<LibraryCase, 'hash' | 'file'> => ({
    id: 'SHOP-TC-0001',
    title: 'A customer can add a product to the cart',
    domain: 'shop',
    capability: 'cart',
    kind: 'automated',
    priority: 'high',
    regression: true,
    status: 'reviewed',
    specs: [{ file: SPEC, test: 'adds a product' }],
    tags: [],
    jira: [],
    preconditions: [],
    steps: ['Open the shop', 'Add the first product'],
    expectedResults: ['the cart badge shows one product'],
    ...fields,
  });
  beforeEach(() => {
    write(
      'qa/library/capabilities.yml',
      'prefix: SHOP\ndomains:\n  shop:\n    title: Shop\n    capabilities:\n      cart:\n        title: Cart\n      checkout:\n        title: Checkout\n',
    );
    const cases = [
      testCase({}),
      testCase({
        id: 'SHOP-TC-0002',
        title: 'A customer can add one product to the cart',
        kind: 'manual',
        specs: [],
      }),
      testCase({
        id: 'SHOP-TC-0003',
        title: 'Pay by invoice',
        capability: 'checkout',
        status: 'draft',
        kind: 'manual',
        specs: [],
        steps: ['Pay'],
        expectedResults: ['paid'],
      }),
    ];
    for (const entry of cases) {
      write(`qa/library/shop/${entry.capability}/${entry.id}.md`, renderTestCase(entry));
    }
  });

  it('counts what is reviewed, and finds duplicates, old cases, missing results and gaps', () => {
    const file = 'qa/library/shop/cart/SHOP-TC-0002.md';
    const info = insights(
      { name: 'shop', root },
      { now, history: {}, changes: new Map([[file, now - 400 * 86_400_000]]) },
    );
    expect(info.metrics).toEqual({
      cases: 2,
      automated: 1,
      regression: 2,
      capabilities: 2,
      covered: 1,
      tests: 0,
      unstable: 0,
    });
    expect(info.domains).toEqual([
      { name: 'shop', title: 'Shop', capabilities: 2, covered: 1, cases: 2, automated: 1 },
    ]);
    expect(info.care.duplicates).toMatchObject([
      { first: { id: 'SHOP-TC-0001' }, second: { id: 'SHOP-TC-0002' } },
    ]);
    expect(info.care.outdated).toMatchObject([{ id: 'SHOP-TC-0002', days: 400 }]);
    expect(info.care.unexecuted).toMatchObject([{ id: 'SHOP-TC-0001' }]);
    expect(info.care.uncovered).toEqual([{ capability: 'checkout', title: 'Checkout', domain: 'shop' }]);
  });

  it('knows a case as executed from the history of its test', () => {
    const history = { [historyKey('shop', 'int', ADDS)]: { outcomes: 'pl', last: now } };
    const info = insights({ name: 'shop', root }, { now, history, changes: new Map() });
    expect(info.care.unexecuted).toEqual([]);
    expect(info.metrics).toMatchObject({ tests: 1, unstable: 1 });
    expect(info.unstable[0]).toMatchObject({ test: ADDS, stage: 'int' });
  });

  it('compares only cases of the same domain', () => {
    const cases = [testCase({}), testCase({ id: 'SHOP-TC-0009', domain: 'other' })] as LibraryCase[];
    expect(duplicateCases(cases)).toEqual([]);
  });

  it('reads the last change of a case from Git, relative to the project', () => {
    expect(libraryChanges(root)).toEqual(new Map());
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
        cwd: path.dirname(root),
        env: { ...process.env, GIT_COMMITTER_DATE: '2024-01-02T00:00:00Z' },
      });
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'cases', '--no-gpg-sign');
    expect(libraryChanges(root).get('qa/library/shop/cart/SHOP-TC-0001.md')).toBe(Date.parse('2024-01-02'));
  });
});
