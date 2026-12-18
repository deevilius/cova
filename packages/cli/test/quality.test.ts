import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  type JiraIssue,
  MemoryCredentialStore,
  type OctaneClient,
  type OctaneTest,
  type OctaneTestInput,
  type OctaneTestKind,
} from '@comdirect-qa/cova-integrations';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type Capability,
  type LibraryCase,
  type LibraryScan,
  parseTestCase,
  testCaseHash,
} from '../src/commands/library.js';
import { checkFieldValue, Connections, SERVICE_SPECS } from '../src/quality/connections.js';
import { octaneInputOf, octaneName, publishCase, pushPlan, pushResults } from '../src/quality/octane.js';
import {
  evaluateGate,
  gateMarkdown,
  type GateInput,
  isBlockingDefect,
  isOpenDefect,
  parseRelease,
  type Release,
  releaseFileName,
  renderRelease,
  scanReleases,
  suggestScope,
  validateRelease,
  writeRelease,
} from '../src/quality/release.js';
import { caseResults, type Report, reportTests } from '../src/quality/results.js';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-quality-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const capabilities: Capability[] = [
  { name: 'cart', title: 'Cart', jira: { components: ['Cart'], labels: [] }, confluence: ['12345'] },
  {
    name: 'checkout',
    title: 'Checkout',
    jira: { components: ['Checkout'], labels: ['pay'] },
    confluence: [],
  },
];

function libraryCase(fields: Partial<LibraryCase> = {}): LibraryCase {
  const content = {
    title: 'A customer can add a product to the cart',
    priority: 'high' as const,
    preconditions: ['logged in'],
    steps: ['Add the backpack', 'Open the cart'],
    expectedResults: ['the cart shows the backpack'],
  };
  const testCase: LibraryCase = {
    id: 'SHOP-TC-0001',
    capability: 'cart',
    kind: 'automated',
    regression: true,
    status: 'reviewed',
    specs: [{ file: 'spec/web/cart.spec.ts', test: 'adds a product' }],
    tags: [],
    jira: [],
    file: 'qa/library/cart/SHOP-TC-0001.md',
    hash: testCaseHash(content),
    ...content,
    ...fields,
  };
  return { ...testCase, hash: testCaseHash(testCase) };
}

const scan = (cases: LibraryCase[]): LibraryScan => ({
  exists: true,
  prefix: 'SHOP',
  capabilities,
  cases,
  problems: [],
});

const issue = (key: string, fields: Partial<JiraIssue> = {}): JiraIssue => ({
  key,
  id: key,
  summary: `Ticket ${key}`,
  status: 'Done',
  statusCategory: 'done',
  components: [],
  labels: [],
  fixVersions: ['2026.12'],
  url: `https://jira.example.test/browse/${key}`,
  ...fields,
});

describe('release files', () => {
  const release: Release = {
    version: '2026.12',
    jira: 'SHOP',
    stage: 'abn',
    created: '2026-12-01',
    notes: "the customer's\nchristmas release",
    tickets: ['SHOP-101'],
    cases: ['SHOP-TC-0001', 'SHOP-TC-0002'],
  };

  it('renders and parses a release the same', () => {
    const { release: parsed, errors } = parseRelease(renderRelease(release));
    expect(errors).toEqual([]);
    expect(parsed).toEqual({ ...release, notes: "the customer's christmas release" });
  });

  it('names the file after the version', () => {
    expect(releaseFileName('2026.12')).toBe('2026.12.yml');
    expect(releaseFileName(' Sprint 7/8 ')).toBe('Sprint-7-8.yml');
  });

  it('says what is wrong with a release', () => {
    expect(
      validateRelease({
        version: '',
        jira: 'shop',
        stage: 'ABN',
        tickets: ['nope'],
        cases: ['SHOP-TC-0001', 'SHOP-TC-0001', 'x'],
      }),
    ).toEqual([
      expect.stringMatching(/^version/),
      'jira: a Jira project key, e.g. SHOP',
      'stage: the name of a stage, e.g. abn',
      'tickets: not Jira keys: nope',
      'cases: not test case ids: x',
      'cases: an id is listed twice',
    ]);
    expect(parseRelease('version: 1\nfoo: bar\ntickets: x\n').errors).toEqual(
      expect.arrayContaining(['unknown key "foo"', 'type: release is missing', 'tickets must be a list']),
    );
  });

  it('writes, scans and checks release files, newest first', () => {
    expect(scanReleases(dir)).toEqual({ releases: [], problems: [] });
    expect(writeRelease(dir, release)).toBe('qa/releases/2026.12.yml');
    writeRelease(dir, { version: '2026.9', tickets: [], cases: [] });
    fs.writeFileSync(path.join(dir, 'qa/releases/wrong.yml'), 'type: release\nversion: "2027.1"\n');
    const { releases, problems } = scanReleases(dir);
    expect(releases.map((entry) => entry.version)).toEqual(['2027.1', '2026.12', '2026.9']);
    expect(problems).toEqual([
      { file: 'qa/releases/wrong.yml', level: 'error', message: 'file name must be 2027.1.yml' },
    ]);
    expect(() => writeRelease(dir, { version: '', tickets: [], cases: [] })).toThrow(/version/);
  });
});

describe('suggestScope', () => {
  it('suggests the regression cases of the touched capabilities and the cases of the tickets', () => {
    const cases = [
      libraryCase(),
      libraryCase({ id: 'SHOP-TC-0002', regression: false }),
      libraryCase({ id: 'SHOP-TC-0003', status: 'obsolete' }),
      libraryCase({ id: 'SHOP-TC-0004', capability: 'checkout', regression: false, jira: ['SHOP-102'] }),
    ];
    const suggestion = suggestScope(
      [
        issue('SHOP-101', { components: ['Cart'] }),
        issue('SHOP-102'),
        issue('SHOP-103', { labels: ['pay'], statusCategory: 'indeterminate', status: 'In Progress' }),
      ],
      [{ project: 'shop', library: scan(cases) }],
    );
    expect(suggestion.suggested).toEqual(['SHOP-TC-0001', 'SHOP-TC-0004']);
    expect(suggestion.unmapped).toEqual(['SHOP-102']);
    expect(suggestion.tickets.map((ticket) => [ticket.key, ticket.done, ticket.capabilities])).toEqual([
      ['SHOP-101', true, ['shop/cart']],
      ['SHOP-102', true, []],
      ['SHOP-103', false, ['shop/checkout']],
    ]);
    expect(suggestion.capabilities).toEqual([
      {
        project: 'shop',
        capability: 'cart',
        title: 'Cart',
        tickets: ['SHOP-101'],
        cases: ['SHOP-TC-0001', 'SHOP-TC-0002'],
        confluence: ['12345'],
      },
      {
        project: 'shop',
        capability: 'checkout',
        title: 'Checkout',
        tickets: ['SHOP-103'],
        cases: ['SHOP-TC-0004'],
        confluence: [],
      },
    ]);
  });
});

describe('evaluateGate', () => {
  const published = libraryCase({ octane: '1001', octaneHash: undefined });
  const ready = { ...published, octaneHash: published.hash, status: 'published' as const, project: 'shop' };

  const input = (fields: Partial<GateInput> = {}): GateInput => ({
    release: { version: '2026.12', tickets: ['SHOP-101'], cases: ['SHOP-TC-0001'] },
    cases: [ready],
    libraries: [{ project: 'shop', library: scan([ready]) }],
    local: new Map(),
    tickets: [issue('SHOP-101', { components: ['Cart'] })],
    octane: {
      runs: new Map([
        ['1001', { id: 'r1', name: 'run', status: 'Passed', environment: [], kind: 'automated' }],
      ]),
      defects: new Map(),
    },
    jenkins: {
      job: 'cova/main',
      build: {
        number: 7,
        status: 'success',
        started: '2026-12-01T10:00:00Z',
        durationMs: 1000,
        url: 'https://jenkins.example.test/job/cova/7/',
        artifacts: [],
      },
      summary: { passed: 10, failed: 0, skipped: 1 },
    },
    confluenceUrl: 'https://wiki.example.test/',
    ...fields,
  });

  const statuses = (gate: ReturnType<typeof evaluateGate>) =>
    Object.fromEntries(gate.checks.map((entry) => [entry.id, entry.status]));

  it('says go when everything passes, with the traceability row', () => {
    const gate = evaluateGate(input());
    expect(gate.verdict).toBe('go');
    expect(new Set(Object.values(statuses(gate)))).toEqual(new Set(['pass']));
    expect(gate.rows[0]).toMatchObject({
      id: 'SHOP-TC-0001',
      tickets: ['SHOP-101'],
      requirements: ['https://wiki.example.test/pages/viewpage.action?pageId=12345'],
      octaneRun: { status: 'Passed' },
      drift: false,
    });
  });

  it('says incomplete when a tool is not connected', () => {
    const gate = evaluateGate(input({ tickets: undefined, octane: undefined, jenkins: undefined }));
    expect(gate.verdict).toBe('incomplete');
    expect(statuses(gate)).toMatchObject({
      coverage: 'skip',
      'octane-runs': 'skip',
      defects: 'skip',
      jenkins: 'skip',
    });
  });

  it('says no-go for a case outside Octane, a failed run, a blocking defect or a red build', () => {
    const draft = { ...libraryCase({ id: 'SHOP-TC-0002', status: 'draft', specs: [] }), project: 'shop' };
    const gate = evaluateGate(
      input({
        release: { version: '2026.12', tickets: [], cases: ['SHOP-TC-0001', 'SHOP-TC-0002', 'SHOP-TC-0009'] },
        cases: [{ ...ready, octaneHash: 'old' }, draft],
        local: new Map([['SHOP-TC-0001', { status: 'failed', stage: 'abn', finished: 1, test: 'x' }]]),
        tickets: [issue('SHOP-101', { components: ['Checkout'], statusCategory: 'new' }), issue('SHOP-102')],
        octane: {
          runs: new Map([
            ['1001', { id: 'r', name: 'r', status: 'Failed', environment: [], kind: 'automated' }],
          ]),
          defects: new Map([
            [
              '1001',
              [
                { id: 'd1', name: 'Crash', phase: 'Opened', severity: 'Critical', url: 'u1' },
                { id: 'd2', name: 'Typo', phase: 'New', severity: 'Low', url: 'u2' },
                { id: 'd3', name: 'Old', phase: 'Closed', severity: 'Critical', url: 'u3' },
              ],
            ],
          ]),
        },
        jenkins: { ...input().jenkins!, build: { ...input().jenkins!.build!, status: 'failure' } },
      }),
    );
    expect(gate.verdict).toBe('no-go');
    expect(statuses(gate)).toEqual({
      scope: 'fail',
      reviewed: 'fail',
      'octane-record': 'fail',
      drift: 'warn',
      automated: 'warn',
      coverage: 'fail',
      unmapped: 'warn',
      'tickets-done': 'warn',
      'octane-runs': 'fail',
      defects: 'fail',
      jenkins: 'fail',
      local: 'warn',
    });
    expect(gate.rows[0]!.defects.map((defect) => [defect.id, defect.blocking])).toEqual([
      ['d1', true],
      ['d2', false],
    ]);
    const markdown = gateMarkdown(input().release, gate, new Date(0));
    expect(markdown).toContain('# Release 2026.12 – NO-GO');
    expect(markdown).toContain('SHOP-TC-0002');
  });

  it('tells open and blocking defects', () => {
    expect(isOpenDefect({ id: '1', name: 'x', phase: 'Fixed', url: '' })).toBe(true);
    expect(isOpenDefect({ id: '1', name: 'x', phase: 'Rejected', url: '' })).toBe(false);
    expect(isBlockingDefect({ id: '1', name: 'x', phase: 'New', severity: 'High', url: '' })).toBe(true);
    expect(isBlockingDefect({ id: '1', name: 'x', phase: 'New', severity: 'Medium', url: '' })).toBe(false);
  });
});

const report = (status: 'expected' | 'unexpected' | 'flaky', caseId = 'SHOP-TC-0001'): Report => ({
  suites: [
    {
      specs: [
        {
          title: 'adds a product',
          file: 'web/cart.spec.ts',
          tests: [
            {
              status,
              annotations: [{ type: 'test-case', description: caseId }, { type: 'issue' }],
              results: [
                {
                  duration: 1200,
                  startTime: '2026-12-01T10:00:00Z',
                  ...(status === 'unexpected' ? { error: { message: 'Expected backpack\nat line 3' } } : {}),
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

describe('local results', () => {
  it('reads the case ids of a report', () => {
    expect(reportTests(report('unexpected'))).toEqual([
      {
        caseIds: ['SHOP-TC-0001'],
        file: 'spec/web/cart.spec.ts',
        title: 'adds a product',
        status: 'failed',
        durationMs: 1200,
        started: new Date('2026-12-01T10:00:00Z'),
        error: 'Expected backpack\nat line 3',
      },
    ]);
  });

  it('keeps the newest result of a case over all stages', () => {
    expect(caseResults(dir).size).toBe(0);
    const write = (stage: string, content: Report, time: number) => {
      const file = path.join(dir, 'target', stage, 'results.json');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(content));
      fs.utimesSync(file, time, time);
    };
    write('local', report('unexpected'), 1000);
    write('abn', report('flaky'), 2000);
    fs.mkdirSync(path.join(dir, 'target', 'broken'));
    fs.writeFileSync(path.join(dir, 'target', 'broken', 'results.json'), '{');
    expect(caseResults(dir).get('SHOP-TC-0001')).toMatchObject({ status: 'flaky', stage: 'abn' });
  });
});

function fakeOctane(existing?: OctaneTest) {
  const calls: Array<[string, unknown]> = [];
  const test = (id: string, kind: OctaneTestKind, input: OctaneTestInput): OctaneTest => ({
    id,
    kind,
    name: input.name,
    description: '',
    descriptionHtml: input.description ?? '',
    applicationModules: [],
    steps: [],
    url: `https://octane.example.test/tests/${id}`,
  });
  const client = {
    getTest: async (id: string) => {
      calls.push(['get', id]);
      return existing!;
    },
    createTest: async (kind: OctaneTestKind, input: OctaneTestInput) => {
      calls.push(['create', { kind, input }]);
      return test('2002', kind, input);
    },
    updateTest: async (id: string, input: OctaneTestInput) => {
      calls.push(['update', { id, input }]);
      return test(id, existing!.kind, input);
    },
  } as unknown as OctaneClient;
  return { client, calls };
}

describe('Octane', () => {
  it('maps a case to an Octane test', () => {
    expect(octaneName({ id: 'SHOP-TC-0001', title: 'x'.repeat(300) })).toHaveLength(255);
    const automated = octaneInputOf('shop', libraryCase());
    expect(automated.kind).toBe('automated');
    expect(automated.input).toMatchObject({ component: 'shop', package: 'cart', className: 'SHOP-TC-0001' });
    expect(automated.input.description).toContain('Add the backpack');
    const manual = octaneInputOf('shop', libraryCase({ kind: 'manual' }));
    expect(manual.kind).toBe('manual');
    expect(manual.input.steps).toEqual([
      { kind: 'step', text: 'Add the backpack' },
      { kind: 'step', text: 'Open the cart' },
      { kind: 'validation', text: 'the cart shows the backpack' },
    ]);
  });

  it('publishes a reviewed case and writes the Octane id back', async () => {
    const testCase = libraryCase();
    fs.mkdirSync(path.join(dir, 'qa/library/cart'), { recursive: true });
    const { client, calls } = fakeOctane();
    const result = await publishCase(client, dir, 'shop', testCase);
    expect(result).toEqual({
      id: '2002',
      created: true,
      url: 'https://octane.example.test/tests/2002',
      file: testCase.file,
    });
    expect(calls[0]![0]).toBe('create');
    const { testCase: written, problems } = parseTestCase(
      fs.readFileSync(path.join(dir, testCase.file), 'utf8'),
    );
    expect(problems.filter((problem) => problem.level === 'error')).toEqual([]);
    expect(written).toMatchObject({ octane: '2002', octaneHash: testCase.hash, status: 'published' });
  });

  it('updates an existing test and refuses drafts and a kind mismatch', async () => {
    fs.mkdirSync(path.join(dir, 'qa/library/cart'), { recursive: true });
    const existing = { id: '1001', kind: 'automated' } as OctaneTest;
    const update = fakeOctane(existing);
    expect((await publishCase(update.client, dir, 'shop', libraryCase({ octane: '1001' }))).created).toBe(
      false,
    );
    expect(update.calls.map(([name]) => name)).toEqual(['get', 'update']);
    await expect(publishCase(update.client, dir, 'shop', libraryCase({ status: 'draft' }))).rejects.toThrow(
      /only a reviewed case/,
    );
    await expect(
      publishCase(update.client, dir, 'shop', libraryCase({ octane: '1001', kind: 'manual' })),
    ).rejects.toThrow(/is automated, the case is manual/);
  });

  it('plans one run per case and skips what cannot be sent', () => {
    const automated = {
      id: '1001',
      kind: 'automated',
      component: 'shop',
      package: 'cart',
      className: 'SHOP-TC-0001',
      name: 'SHOP-TC-0001 x',
    } as OctaneTest;
    const manual = { id: '1003', kind: 'manual' } as OctaneTest;
    const tests = [
      ...reportTests(report('expected')),
      ...reportTests(report('unexpected')),
      ...reportTests(report('expected', 'SHOP-TC-0002')),
      ...reportTests(report('expected', 'SHOP-TC-0003')),
      ...reportTests(report('expected', 'SHOP-TC-0004')),
      ...reportTests(report('expected', 'SHOP-TC-0005')),
    ];
    const cases = new Map([
      ['SHOP-TC-0001', libraryCase({ octane: '1001' })],
      ['SHOP-TC-0002', libraryCase({ id: 'SHOP-TC-0002' })],
      ['SHOP-TC-0003', libraryCase({ id: 'SHOP-TC-0003', octane: '1003' })],
      ['SHOP-TC-0004', libraryCase({ id: 'SHOP-TC-0004', octane: '1004' })],
    ]);
    const plan = pushPlan(
      tests,
      cases,
      new Map([
        ['1001', automated],
        ['1003', manual],
      ]),
      { reportUrl: 'https://jenkins.example.test/job/cova/7/' },
    );
    expect(plan.cases).toEqual([{ id: 'SHOP-TC-0001', octane: '1001', status: 'Failed' }]);
    expect(plan.runs[0]).toMatchObject({
      status: 'Failed',
      durationMs: 2400,
      error: { message: 'Expected backpack' },
      externalReportUrl: 'https://jenkins.example.test/job/cova/7/',
    });
    expect(plan.skipped).toEqual([
      'SHOP-TC-0002: not published to Octane',
      'SHOP-TC-0003: Octane test 1003 is a manual test',
      'SHOP-TC-0004: Octane test 1004 not found',
      'SHOP-TC-0005: not in the test library',
    ]);
    expect(pushResults(plan, { stage: 'abn', project: 'shop', release: '2026.12' })).toMatchObject({
      release: '2026.12',
      environment: { Stage: 'abn' },
    });
  });
});

describe('Connections', () => {
  const connections = (env: NodeJS.ProcessEnv = {}) => {
    const store = new MemoryCredentialStore();
    return {
      store,
      connections: new Connections({
        root: dir,
        env,
        settingsFile: path.join(dir, 'home/settings.json'),
        store,
      }),
    };
  };

  it('checks field values', () => {
    const [url] = SERVICE_SPECS.jira.fields;
    expect(checkFieldValue(url!, 'https://jira.example.test')).toBeUndefined();
    expect(checkFieldValue(url!, 'jira.example.test')).toMatch(/http/);
    expect(checkFieldValue({ ...url!, kind: 'id' }, '12a')).toMatch(/digits/);
    expect(checkFieldValue({ ...url!, kind: 'text' }, 'two words')).toMatch(/one word/);
  });

  it('saves settings and tokens, and never returns a token', async () => {
    const { connections: subject, store } = connections();
    expect((await subject.info()).services.every((service) => !service.configured)).toBe(true);
    await subject.save(
      'jira',
      { JIRA_URL: 'https://jira.example.test', JIRA_PROJECT: 'SHOP' },
      ' secret-token ',
    );
    expect(await store.get('jira')).toBe('secret-token');
    const info = await subject.info();
    const jira = info.services.find((service) => service.service === 'jira')!;
    expect(jira).toMatchObject({ configured: true, secret: { set: true, source: 'credential store' } });
    expect(JSON.stringify(info)).not.toContain('secret-token');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'home/settings.json'), 'utf8'))).toEqual({
      variables: { JIRA_URL: 'https://jira.example.test', JIRA_PROJECT: 'SHOP' },
    });
    expect(await subject.variables('jira')).toEqual({
      JIRA_URL: 'https://jira.example.test',
      JIRA_PROJECT: 'SHOP',
      JIRA_TOKEN: 'secret-token',
    });
    await subject.save('jira', { JIRA_PROJECT: '' });
    expect(subject.value('JIRA_PROJECT')).toBeUndefined();
    expect(await subject.forget('jira')).toBe(true);
    await expect(subject.save('jira', { JIRA_URL: 'nope' })).rejects.toThrow(/http/);
    await expect(subject.save('jira', { OCTANE_URL: 'https://x.test' })).rejects.toThrow(/not a setting/);
  });

  it('prefers the environment over .env over the settings file', async () => {
    fs.writeFileSync(
      path.join(dir, '.env'),
      'JENKINS_URL=https://dotenv.example.test\nJENKINS_JOB=from-dotenv\n',
    );
    const { connections: subject } = connections({ JENKINS_JOB: 'from-env', JENKINS_TOKEN: 't' });
    await subject.save('jenkins', { JENKINS_USER: 'tester' });
    const jenkins = (await subject.info()).services.find((service) => service.service === 'jenkins')!;
    expect(jenkins.fields.map((field) => [field.variable, field.value, field.source])).toEqual([
      ['JENKINS_URL', 'https://dotenv.example.test', '.env'],
      ['JENKINS_USER', 'tester', 'settings'],
      ['JENKINS_JOB', 'from-env', 'environment'],
    ]);
    expect(jenkins.secret).toMatchObject({ set: true, source: 'environment' });
  });
});

describe('cova octane push', () => {
  const run = async (values: Record<string, unknown>) => {
    const { octaneCommand } = await import('../src/handlers/octane.js');
    const context = {
      values,
      firstStage: 'local',
      project: async () => ({ name: 'shop', root: dir }),
    } as unknown as Parameters<typeof octaneCommand>[0];
    return octaneCommand(context);
  };
  const writeReport = (content: Report) => {
    fs.mkdirSync(path.join(dir, 'target', 'local'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'target', 'local', 'results.json'), JSON.stringify(content));
  };

  afterEach(() => vi.unstubAllEnvs());

  it('needs the results of the stage', async () => {
    await expect(run({})).rejects.toThrow(/target\/local\/results.json is missing/);
  });

  it('sends nothing when no test names a case, and only from Jenkins', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('CI', '');
    writeReport({
      suites: [{ specs: [{ title: 't', file: 'a.spec.ts', tests: [{ status: 'expected' }] }] }],
    });
    expect(await run({})).toBe(0);
    writeReport(report('expected'));
    await expect(run({})).rejects.toThrow(/only from Jenkins/);
  });
});

describe('cova qa check of releases', () => {
  it('checks release files and the cases of their scope', async () => {
    const { checkReleases } = await import('../src/handlers/qa.js');
    const project = { name: 'shop', root: path.join(dir, 'projects', 'shop') };
    expect(checkReleases(dir, [project])).toEqual([]);
    writeRelease(dir, { version: '2026.12', tickets: [], cases: ['SHOP-TC-0001'] });
    expect(checkReleases(dir, [project])).toEqual([
      {
        level: 'error',
        file: 'qa/releases/2026.12.yml',
        message: 'cases not in any test library: SHOP-TC-0001',
      },
    ]);
  });
});

describe('manual testing', () => {
  const run = (id: string, status: string, environment: string[] = []) => ({
    id,
    name: `run ${id}`,
    status,
    environment,
    kind: 'manual' as const,
  });

  it('tells the stage of a run and the state of a status', async () => {
    const { runOnStage, stateOfStatus } = await import('../src/quality/manual.js');
    expect(runOnStage(run('1', 'Passed', ['Stage: ABN']), 'abn')).toBe(true);
    expect(runOnStage(run('1', 'Passed', ['ABN']), 'abn')).toBe(true);
    expect(runOnStage(run('1', 'Passed', ['Stage: ABN2']), 'abn')).toBe(false);
    expect(runOnStage(run('1', 'Passed'), undefined)).toBe(true);
    expect(['Passed', 'failed', 'Blocked', 'Not Completed', 'Planned'].map(stateOfStatus)).toEqual([
      'passed',
      'failed',
      'blocked',
      'open',
      'open',
    ]);
  });

  it('builds the worklist of the manual cases on a stage', async () => {
    const { manualCounts, manualWorklist } = await import('../src/quality/manual.js');
    const manual = (id: string, fields: Partial<LibraryCase> = {}) => ({
      ...libraryCase({ id, kind: 'manual', ...fields }),
      project: 'shop',
    });
    const cases = [
      manual('SHOP-TC-0001', { octane: '11' }),
      manual('SHOP-TC-0002', { octane: '12' }),
      manual('SHOP-TC-0003'),
      manual('SHOP-TC-0004', { octane: '14', status: 'obsolete' }),
      { ...libraryCase({ id: 'SHOP-TC-0005', octane: '15' }), project: 'shop' },
      manual('SHOP-TC-0006', { octane: '16', octaneHash: 'old' }),
    ];
    const runs = new Map([
      ['11', [run('101', 'Failed', ['Stage: INT']), run('100', 'Passed', ['Stage: ABN'])]],
      ['12', [run('102', 'Passed', ['Stage: INT'])]],
    ]);
    const list = manualWorklist(cases, runs, {
      stage: 'abn',
      url: (type, id) => `https://octane.example.test/${type}/${id}`,
    });
    expect(list.map((entry) => [entry.id, entry.state, entry.run?.id])).toEqual([
      ['SHOP-TC-0001', 'passed', '100'],
      ['SHOP-TC-0002', 'not-run', undefined],
      ['SHOP-TC-0003', 'not-in-octane', undefined],
      ['SHOP-TC-0006', 'not-run', undefined],
    ]);
    expect(list[0]).toMatchObject({
      testUrl: 'https://octane.example.test/test/11',
      file: 'projects/shop/qa/library/cart/SHOP-TC-0001.md',
      runs: [
        { id: '101', onStage: false, url: 'https://octane.example.test/run/101' },
        { id: '100', onStage: true },
      ],
    });
    expect(list[3]!.drift).toBe(true);
    expect(manualCounts(list)).toEqual({
      'not-in-octane': 1,
      'not-run': 2,
      open: 0,
      failed: 0,
      blocked: 0,
      passed: 1,
    });
    expect(manualWorklist(cases, undefined)[0]).toMatchObject({ state: 'not-run', runs: [] });
  });
});
