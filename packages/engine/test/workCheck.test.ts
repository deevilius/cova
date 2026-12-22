import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { doctorWork } from '../src/commands/doctor.js';
import type { Connections } from '../src/quality/connections.js';
import { openMarks, workChecks } from '../src/quality/workCheck.js';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-work-'));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

const field = (name: string, required = false) => ({
  name,
  label: name.toUpperCase(),
  required,
  editable: true,
});
const ticket = (epic?: string) => ({ key: 'SHOP-1', ...(epic ? { epic } : {}) });

/** Connections whose systems answer as told; everything is fine by default. */
function connections(answers: Record<string, unknown> = {}, values: Record<string, string> = {}) {
  const settings: Record<string, string> = { JIRA_PROJECT: 'SHOP', JENKINS_JOB: 'cova/main', ...values };
  const reply = (key: string, fallback: unknown) => async () => {
    const answer = key in answers ? answers[key] : fallback;
    if (answer instanceof Error) {
      throw answer;
    }
    return answer;
  };
  return {
    test: (service: string) => reply(service, 'signed in as Pat')(),
    value: (variable: string) => settings[variable],
    jira: async () => ({
      fieldNames: reply('fields', ['Summary', 'Test-Verantwortlicher']),
      myTickets: reply('tickets', [ticket('SHOP-9')]),
      requirementPages: reply('pages', [
        { title: 'FA', url: 'https://wiki.example.test/pages/viewpage.action?pageId=1' },
      ]),
      fixVersions: reply('versions', [{ released: false, archived: false }]),
    }),
    confluence: async () => ({ getPage: reply('page', { title: 'FA' }) }),
    octane: async () => ({
      testFields: reply(
        'octaneFields',
        ['name', 'description', 'product_areas', 'component', 'package', 'class_name'].map((name) =>
          field(name),
        ),
      ),
      signOut: async () => {},
    }),
    jenkins: async () => ({
      builds: reply('builds', [
        { number: 8, status: 'running' },
        { number: 7, status: 'success' },
      ]),
      testSummary: reply('summary', { passed: 3, failed: 0, skipped: 1 }),
    }),
  } as unknown as Connections;
}

async function check(answers?: Record<string, unknown>, values?: Record<string, string>): Promise<string[]> {
  const lines: string[] = [];
  for await (const { checks } of workChecks(root, connections(answers, values))) {
    lines.push(
      ...checks.map(({ status, message, hint }) => `${status} ${message}${hint ? ` | ${hint}` : ''}`),
    );
  }
  return lines;
}

describe('cova doctor --work', () => {
  it('ticks off every assumption', async () => {
    expect(await check()).toEqual([
      'ok Connected: signed in as Pat',
      'ok The user field "Test-Verantwortlicher" exists',
      'ok 1 open ticket of yours',
      'ok The FA is found through the epic SHOP-9',
      'ok Project SHOP has 1 open fix versions',
      'ok Connected: signed in as Pat',
      'ok The page of the FA can be read',
      'ok Connected: signed in as Pat',
      'ok Manual tests have every field COVA writes',
      'ok Automated tests have every field COVA writes',
      'ok Connected: signed in as Pat',
      'ok Job cova/main is there',
      'ok It publishes test results',
      'ok Nothing waits for the work PC any more',
    ]);
  });

  it.each([
    [
      { fields: ['Testverantwortlicher', 'Verantwortlicher'] },
      'Similar names: Testverantwortlicher, Verantwortlicher.',
    ],
    [{ tickets: [] }, 'warn No open ticket of yours'],
    [{ tickets: [ticket()] }, 'warn None of your tickets has an epic'],
    [{ pages: [] }, 'warn No Confluence page at the epics SHOP-9'],
    [{ versions: [] }, 'warn Project SHOP has no open fix version'],
    [{ page: new Error('403') }, 'fail FA: 403'],
    [
      { octaneFields: [field('name'), field('risk', true)] },
      'fail Manual tests lack description, product_areas',
    ],
    [{ octaneFields: [field('name'), field('risk', true)] }, 'warn Automated tests demand more: RISK'],
    [{ octaneFields: new Error('403 forbidden') }, 'fail Manual tests: 403 forbidden'],
    [{ builds: [] }, 'warn Job cova/main has no finished build'],
    [{ summary: undefined }, 'warn Its last build has no test results'],
    [{ octane: new Error('no key') }, 'fail Not connected: no key'],
  ])('says what is wrong: %o', async (answers, expected) => {
    expect((await check(answers)).join('\n')).toContain(expected);
  });

  it('checks nothing more of a system it cannot sign in to', async () => {
    const off = Object.fromEntries(
      ['jira', 'confluence', 'octane', 'jenkins'].map((name) => [name, new Error('off')]),
    );
    expect((await check(off)).filter((line) => line.startsWith('fail'))).toHaveLength(4);
    expect(await check(off)).toHaveLength(5);
    expect((await check({}, { JENKINS_JOB: '' })).join('\n')).toContain('warn No regression job chosen');
  });

  it('lists the files that wait for the work PC, and prints a verdict', async () => {
    const write = (file: string, text: string) => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    };
    write('projects/shop/src/LoginPage.ts', '// TODO(work PC): selectors');
    write('projects/shop/target/old.md', 'TODO(work PC)');
    write('packages/comdirect/src/a.ts', 'done');
    expect(openMarks(root)).toEqual(['projects/shop/src/LoginPage.ts']);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await doctorWork(root, connections({ octane: new Error('no key') }))).toEqual({
      problems: 1,
      warnings: 1,
    });
    const text = log.mock.calls.flat().join('\n');
    expect(text).toContain('1 problem, 1 warning. Nothing was changed.');
  });
});
