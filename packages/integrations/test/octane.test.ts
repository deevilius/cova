import { describe, expect, it, vi } from 'vitest';

import {
  formatScript,
  htmlToText,
  IntegrationError,
  OctaneClient,
  type OctaneClientOptions,
  octaneSettings,
  parseScript,
  runIdentity,
  testResultsXml,
  textToHtml,
} from '../src/index.js';
import { type Call, fakeFetch, jsonBody, type Reply } from './fakeFetch.js';

const BASE = 'https://octane.placeholder.invalid';
const WS = `${BASE}/api/shared_spaces/1001/workspaces/1002`;
const SECRET = 'synthetic-client-secret-0001';
const SIGN_IN = `POST ${BASE}/authentication/sign_in`;
const SESSION: Reply = {
  headers: {
    'set-cookie': ['LWSSO_COOKIE_KEY=session-cookie-1; Path=/; HttpOnly', 'OCTANE_USER=api-key-user; Path=/'],
  },
};

function client(routes: Parameters<typeof fakeFetch>[0], options: OctaneClientOptions = {}) {
  const fake = fakeFetch({ [SIGN_IN]: SESSION, ...routes });
  const octane = new OctaneClient(
    { baseUrl: BASE, sharedSpaceId: '1001', workspaceId: '1002', clientId: 'client-1', clientSecret: SECRET },
    { fetchImpl: fake.fetch, env: {}, ...options },
  );
  return { octane, calls: fake.calls };
}

/** Shapes as the Octane REST API returns them (synthetic values). */
const manualEntity = {
  type: 'test',
  id: '2001',
  name: 'Customer removes a product from the cart',
  description: '<html><body><p>Removing &amp; re-adding</p><p>line 1<br />line 2</p></body></html>',
  product_areas: { total_count: 1, data: [{ type: 'product_area', id: '3001', name: 'Cart' }] },
  phase: { type: 'phase', id: 'phase.test_manual.new', name: 'New' },
  last_modified: '2026-12-01T10:00:00Z',
};
const automatedEntity = {
  type: 'test',
  id: '2002',
  name: 'lets a customer remove a product',
  description: null,
  product_areas: { data: [] },
  phase: null,
  component: 'saucedemo',
  package: 'spec.web',
  class_name: 'cart.spec.ts',
};
const SCRIPT = '- Open the cart\n- ?The product is listed\n\n- @2005\n-   \nnot a step';
const manualFields = 'name,description,product_areas,phase,last_modified';
const automatedFields = `${manualFields},component,package,class_name`;

describe('octaneSettings', () => {
  const key = { OCTANE_CLIENT_ID: 'id', OCTANE_CLIENT_SECRET: 'secret' };

  it('reads ids from the variables or from the browser URL', () => {
    expect(
      octaneSettings({ OCTANE_URL: `${BASE}/`, OCTANE_SHARED_SPACE: '1', OCTANE_WORKSPACE: '2', ...key }),
    ).toEqual({
      baseUrl: BASE,
      sharedSpaceId: '1',
      workspaceId: '2',
      clientId: 'id',
      clientSecret: 'secret',
    });
    expect(
      octaneSettings(
        { OCTANE_URL: `${BASE}/ui/?p=1001/1002#/entity-navigation` },
        { clientId: 'c', clientSecret: 's' },
      ),
    ).toEqual({
      baseUrl: BASE,
      sharedSpaceId: '1001',
      workspaceId: '1002',
      clientId: 'c',
      clientSecret: 's',
    });
  });

  it('names what is missing', () => {
    expect(() => octaneSettings({})).toThrow(/OCTANE_URL is not set/);
    expect(() => octaneSettings({ OCTANE_URL: BASE, ...key })).toThrow(
      /OCTANE_SHARED_SPACE and OCTANE_WORKSPACE/,
    );
    expect(() => octaneSettings({ OCTANE_URL: `${BASE}/ui/?p=1/2` })).toThrow(/No Octane API key/);
  });
});

describe('scripts and descriptions', () => {
  it('parses and formats manual test scripts', () => {
    const steps = parseScript(SCRIPT);
    expect(steps).toEqual([
      { kind: 'step', text: 'Open the cart' },
      { kind: 'validation', text: 'The product is listed' },
      { kind: 'call', text: '2005' },
    ]);
    expect(formatScript([...steps, { kind: 'step', text: 'two\n  lines ' }])).toBe(
      '- Open the cart\n- ?The product is listed\n- @2005\n- two lines',
    );
  });

  it('converts descriptions between text and HTML', () => {
    expect(textToHtml('A & <b>\nnext\n\nsecond "q"')).toBe(
      '<html><body><p>A &amp; &lt;b&gt;<br />next</p><p>second &quot;q&quot;</p></body></html>',
    );
    expect(htmlToText(manualEntity.description)).toBe('Removing & re-adding\n\nline 1\nline 2');
    expect(htmlToText('<div>a&nbsp;b &lt;c&gt; &quot;d&quot; &#39;e&apos;</div>')).toBe('a b <c> "d" \'e\'');
  });
});

describe('testResultsXml', () => {
  it('writes the XML of the test-results endpoint, escaped', () => {
    const xml = testResultsXml(
      {
        release: 'R & D',
        applicationModules: ['3001'],
        environment: { Stage: 'ABN', Browser: 'Chromium' },
        runs: [
          {
            module: 'saucedemo',
            package: 'spec.web',
            className: 'cart.spec.ts',
            name: 'removes "it"',
            status: 'Passed',
            durationMs: 1234.4,
            started: new Date(5000),
            externalReportUrl: 'https://jenkins.placeholder.invalid/job/cova/42/',
          },
          {
            name: 'fails',
            status: 'Failed',
            durationMs: 10,
            error: { message: 'expected <1>', details: 'at x & y' },
          },
        ],
      },
      () => new Date(9000),
    );
    expect(xml).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<test_result>',
        '  <release name="R &amp; D"/>',
        '  <product_areas>',
        '    <product_area_ref id="3001"/>',
        '  </product_areas>',
        '  <environment>',
        '    <taxonomy type="Stage" value="ABN"/>',
        '    <taxonomy type="Browser" value="Chromium"/>',
        '  </environment>',
        '  <test_runs>',
        '    <test_run module="saucedemo" package="spec.web" class="cart.spec.ts" name="removes &quot;it&quot;" duration="1234" status="Passed" started="5000" external_report_url="https://jenkins.placeholder.invalid/job/cova/42/"/>',
        '    <test_run name="fails" duration="10" status="Failed" started="9000">',
        '      <error type="Error" message="expected &lt;1&gt;">at x &amp; y</error>',
        '    </test_run>',
        '  </test_runs>',
        '</test_result>',
      ].join('\n'),
    );
    expect(testResultsXml({ runs: [] })).not.toContain('<release');
  });
});

describe('OctaneClient', () => {
  it('signs in with the API key and sends the session cookie', async () => {
    const { octane, calls } = client({ [`GET ${WS}`]: { body: { id: '1002', name: 'COVA workspace' } } });
    expect(await octane.workspaceName()).toBe('COVA workspace');
    expect(jsonBody(calls[0])).toEqual({ client_id: 'client-1', client_secret: SECRET });
    expect(calls[1].headers.Cookie).toBe('LWSSO_COOKIE_KEY=session-cookie-1; OCTANE_USER=api-key-user');
  });

  it('reads a manual test with its script', async () => {
    const { octane } = client({
      [`GET ${WS}/tests/2001?fields=subtype`]: { body: { id: '2001', subtype: 'test_manual' } },
      [`GET ${WS}/manual_tests/2001?fields=${manualFields}`]: { body: manualEntity },
      [`GET ${WS}/tests/2001/script`]: { body: { script: SCRIPT } },
    });
    expect(await octane.getTest('2001')).toEqual({
      id: '2001',
      kind: 'manual',
      name: 'Customer removes a product from the cart',
      description: 'Removing & re-adding\n\nline 1\nline 2',
      descriptionHtml: manualEntity.description,
      applicationModules: [{ id: '3001', name: 'Cart' }],
      phase: { id: 'phase.test_manual.new', name: 'New' },
      steps: parseScript(SCRIPT),
      component: undefined,
      package: undefined,
      className: undefined,
      lastModified: '2026-12-01T10:00:00Z',
      url: `${BASE}/ui/?p=1001/1002#/entity-navigation?entityType=test&id=2001`,
    });
  });

  it('reads an automated test with the fields results are matched by', async () => {
    const { octane } = client({
      [`GET ${WS}/tests/2002?fields=subtype`]: { body: { id: '2002', subtype: 'test_automated' } },
      [`GET ${WS}/automated_tests/2002?fields=${automatedFields}`]: { body: automatedEntity },
    });
    const test = await octane.getTest('2002');
    expect(test).toMatchObject({
      kind: 'automated',
      description: '',
      steps: [],
      applicationModules: [],
      phase: undefined,
    });
    expect(runIdentity(test)).toEqual({
      module: 'saucedemo',
      package: 'spec.web',
      className: 'cart.spec.ts',
      name: 'lets a customer remove a product',
    });
  });

  it('rejects ids that are no numbers and test types COVA does not handle', async () => {
    const { octane } = client({
      [`GET ${WS}/tests/2003?fields=subtype`]: { body: { id: '2003', subtype: 'test_suite' } },
      [`GET ${WS}/tests/2004?fields=subtype`]: { body: { id: '2004' } },
    });
    await expect(octane.getTest('12; DROP')).rejects.toThrow(/not an Octane id/);
    await expect(octane.getTest('2003')).rejects.toThrow(
      /is a test_suite – COVA handles manual and automated/,
    );
    await expect(octane.getTest('2004')).rejects.toThrow(/is a test –/);
  });

  it('creates a manual test with description, application module and script', async () => {
    const { octane, calls } = client({
      [`POST ${WS}/manual_tests`]: {
        status: 201,
        body: { total_count: 1, data: [{ type: 'test', id: '2001' }] },
      },
      [`PUT ${WS}/tests/2001/script`]: { body: { script: SCRIPT } },
      [`GET ${WS}/tests/2001?fields=subtype`]: { body: { id: '2001', subtype: 'test_manual' } },
      [`GET ${WS}/manual_tests/2001?fields=${manualFields}`]: { body: manualEntity },
      [`GET ${WS}/tests/2001/script`]: { body: { script: SCRIPT } },
    });
    const test = await octane.createTest('manual', {
      name: manualEntity.name,
      description: 'Removing & re-adding',
      applicationModules: ['3001'],
      steps: parseScript(SCRIPT),
      component: 'ignored for manual tests',
    });
    expect(test.id).toBe('2001');
    expect(jsonBody(calls.find((call) => call.url === `${WS}/manual_tests`))).toEqual({
      data: [
        {
          name: manualEntity.name,
          description: '<html><body><p>Removing &amp; re-adding</p></body></html>',
          product_areas: { data: [{ type: 'product_area', id: '3001' }] },
        },
      ],
    });
    expect(jsonBody(calls.find((call) => call.method === 'PUT'))).toEqual({
      script: '- Open the cart\n- ?The product is listed\n- @2005',
      comment: 'Updated by COVA',
      revision_type: 'Minor',
    });
  });

  it('creates an automated test with its identity fields', async () => {
    const { octane, calls } = client({
      [`POST ${WS}/automated_tests`]: { status: 201, body: { data: [{ id: '2002' }] } },
      [`GET ${WS}/tests/2002?fields=subtype`]: { body: { id: '2002', subtype: 'test_automated' } },
      [`GET ${WS}/automated_tests/2002?fields=${automatedFields}`]: { body: automatedEntity },
    });
    await octane.createTest('automated', {
      name: automatedEntity.name,
      component: 'saucedemo',
      package: 'spec.web',
      className: 'cart.spec.ts',
      steps: [{ kind: 'step', text: 'not written for automated tests' }],
    });
    expect(jsonBody(calls[1])).toEqual({
      data: [
        {
          name: automatedEntity.name,
          component: 'saucedemo',
          package: 'spec.web',
          class_name: 'cart.spec.ts',
        },
      ],
    });
    expect(calls.some((call) => call.url.endsWith('/script'))).toBe(false);
  });

  it('says when Octane returns no id for a created test', async () => {
    const { octane } = client({ [`POST ${WS}/manual_tests`]: { body: { data: [] } } });
    await expect(octane.createTest('manual', { name: 'x' })).rejects.toThrow(/returned no id/);
  });

  it('updates a test on the endpoint of its kind, with a script comment', async () => {
    const { octane, calls } = client({
      [`GET ${WS}/tests/2001?fields=subtype`]: { body: { id: '2001', subtype: 'test_manual' } },
      [`GET ${WS}/manual_tests/2001?fields=${manualFields}`]: { body: manualEntity },
      [`GET ${WS}/tests/2001/script`]: { body: { script: SCRIPT } },
      [`PUT ${WS}/manual_tests/2001`]: { body: { id: '2001' } },
      [`PUT ${WS}/tests/2001/script`]: { body: {} },
    });
    await octane.updateTest('2001', {
      name: 'Renamed',
      steps: [{ kind: 'step', text: 'Only step' }],
      comment: 'v2',
    });
    const puts = calls.filter((call) => call.method === 'PUT');
    expect(jsonBody(puts[0])).toEqual({ name: 'Renamed' });
    expect(jsonBody(puts[1])).toEqual({ script: '- Only step', comment: 'v2', revision_type: 'Minor' });
  });

  it('updates an automated test without touching a script', async () => {
    const { octane, calls } = client({
      [`GET ${WS}/tests/2002?fields=subtype`]: { body: { id: '2002', subtype: 'test_automated' } },
      [`GET ${WS}/automated_tests/2002?fields=${automatedFields}`]: { body: automatedEntity },
      [`PUT ${WS}/automated_tests/2002`]: { body: { id: '2002' } },
    });
    await octane.updateTest('2002', { name: 'n', description: '', steps: [] });
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1);
  });

  it('reads the latest runs of a test, newest first', async () => {
    const query = encodeURIComponent('"test={id EQ 2002}"');
    const { octane } = client({
      [`GET ${WS}/runs?query=${query}&order_by=-id&limit=2&fields=name,subtype,native_status,started,release,taxonomies`]:
        {
          body: {
            total_count: 2,
            data: [
              {
                id: '5002',
                name: 'lets a customer remove a product',
                subtype: 'run_automated',
                native_status: {
                  type: 'list_node',
                  id: '1',
                  logical_name: 'list_node.run_native_status.failed',
                },
                started: '2026-12-02T06:00:00Z',
                release: { type: 'release', id: '7', name: '2026.12' },
                taxonomies: {
                  data: [
                    { id: '1', name: 'ABN', parent: { id: '9', name: 'Stage' } },
                    { id: '2', name: 'Chromium' },
                  ],
                },
              },
              { id: '5001', subtype: 'run_manual', native_status: { name: 'Passed' } },
            ],
          },
        },
    });
    expect(await octane.latestRuns('2002', 2)).toEqual([
      {
        id: '5002',
        name: 'lets a customer remove a product',
        status: 'failed',
        started: '2026-12-02T06:00:00Z',
        release: '2026.12',
        environment: ['Stage: ABN', 'Chromium'],
        kind: 'automated',
      },
      {
        id: '5001',
        name: '',
        status: 'Passed',
        started: undefined,
        release: undefined,
        environment: [],
        kind: 'manual',
      },
    ]);
  });

  it('reads the defects linked to tests once each, in batches', async () => {
    const ids = Array.from({ length: 51 }, (_, index) => String(2001 + index));
    const fields = '&fields=name,phase,severity,priority&limit=1000';
    const first = encodeURIComponent(
      `"test={${ids
        .slice(0, 50)
        .map((id) => `id EQ ${id}`)
        .join('||')}}"`,
    );
    const second = encodeURIComponent('"test={id EQ 2051}"');
    const defect = {
      id: '4001',
      name: 'Cart badge shows the wrong count',
      phase: { id: 'phase.defect.opened', name: 'Opened' },
      severity: { logical_name: 'list_node.severity.high' },
      priority: null,
    };
    const { octane } = client({
      [`GET ${WS}/defects?query=${first}${fields}`]: { body: { data: [defect] } },
      [`GET ${WS}/defects?query=${second}${fields}`]: { body: { data: [defect, { id: '4002' }] } },
    });
    expect(await octane.defectsOfTests([...ids, '2001'])).toEqual([
      {
        id: '4001',
        name: 'Cart badge shows the wrong count',
        phase: 'Opened',
        severity: 'high',
        priority: undefined,
        url: `${BASE}/ui/?p=1001/1002#/entity-navigation?entityType=defect&id=4001`,
      },
      { id: '4002', name: '', phase: '?', severity: undefined, priority: undefined, url: expect.any(String) },
    ]);
  });

  it('takes the defect field that links tests from the options', async () => {
    const query = encodeURIComponent('"linked_tests={id EQ 2001}"');
    const { octane, calls } = client(
      {
        [`GET ${WS}/defects?query=${query}&fields=name,phase,severity,priority&limit=1000`]: {
          body: { data: [] },
        },
      },
      { defectTestField: 'linked_tests' },
    );
    expect(await octane.defectsOfTests(['2001'])).toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it('signs in again once when the session has expired', async () => {
    const { octane, calls } = client({
      [`GET ${WS}`]: [{ status: 401 }, { body: { id: '1002' } }],
    });
    expect(await octane.workspaceName()).toBe('1002');
    expect(calls.map((call) => call.method + (call.url.endsWith('sign_in') ? ' sign_in' : ''))).toEqual([
      'POST sign_in',
      'GET',
      'POST sign_in',
      'GET',
    ]);
  });

  it('signs in once for parallel requests and signs out', async () => {
    const { octane, calls } = client({
      [`GET ${WS}`]: { body: { id: '1002', name: 'w' } },
      [`POST ${BASE}/authentication/sign_out`]: { body: {} },
    });
    await Promise.all([octane.workspaceName(), octane.workspaceName(), octane.signIn()]);
    expect(calls.filter((call) => call.url.endsWith('sign_in'))).toHaveLength(1);
    await octane.signOut();
    await octane.signOut();
    expect(calls.filter((call) => call.url.endsWith('sign_out'))).toHaveLength(1);
  });

  it('explains a rejected API key and never shows the secret or the session cookie', async () => {
    const rejected = client({
      [SIGN_IN]: { status: 401, body: { description_translated: `bad ${SECRET}` } },
    }).octane;
    const error = await rejected.workspaceName().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(IntegrationError);
    expect(String(error)).toMatch(/Octane sign-in: HTTP 401 – bad \*\*\* – check the Octane API key/);

    const leaky = client({
      [`GET ${WS}`]: { status: 500, body: { description: 'session session-cookie-1 broken' } },
    }).octane;
    const leak = await leaky.workspaceName().catch((caught: unknown) => String(caught));
    expect(leak).not.toContain('session-cookie-1');

    const noCookie = client({ [SIGN_IN]: { body: {} } }).octane;
    await expect(noCookie.signIn()).rejects.toThrow(/no session cookie/);
  });

  it('pushes automated results as XML only on CI and follows their processing', async () => {
    const sleep = vi.fn(async () => undefined);
    const { octane, calls } = client(
      {
        [`POST ${WS}/test-results`]: { status: 202, body: { id: '77', status: 'queued' } },
        [`GET ${WS}/test-results/77`]: [
          { body: { id: '77', status: 'running' } },
          { body: { id: '77', status: 'warning', errorDetails: 'unknown release' } },
        ],
      },
      { env: { CI: 'true' }, sleep },
    );
    const run = { name: 'n', status: 'Passed' as const, durationMs: 1 };
    expect(await octane.pushTestResults({ runs: [run] })).toEqual({
      id: '77',
      status: 'queued',
      errorDetails: undefined,
    });
    const push = calls.find((call: Call) => call.url.endsWith('/test-results'));
    expect(push?.headers['Content-Type']).toBe('application/xml');
    expect(push?.body).toContain('<test_run name="n" duration="1" status="Passed"');
    expect(await octane.waitForTestResults('77', { intervalMs: 10 })).toEqual({
      id: '77',
      status: 'warning',
      errorDetails: 'unknown release',
    });
    expect(sleep).toHaveBeenCalledWith(10);
    await expect(octane.pushTestResults({ runs: [] })).rejects.toThrow(/No test results/);
  });

  it('refuses to push results outside CI unless allowed', async () => {
    const run = { name: 'n', status: 'Passed' as const, durationMs: 1 };
    await expect(client({}).octane.pushTestResults({ runs: [run] })).rejects.toThrow(/only from Jenkins/);
    const allowed = client(
      { [`POST ${WS}/test-results`]: { body: { id: '78' } } },
      { allowResultsOutsideCi: true },
    ).octane;
    expect(await allowed.pushTestResults({ runs: [run] })).toMatchObject({ id: '78', status: 'unknown' });
  });

  it('gives up waiting for results after the timeout', async () => {
    const { octane } = client(
      { [`GET ${WS}/test-results/79`]: { body: { id: '79', status: 'queued' } } },
      { sleep: async () => undefined },
    );
    await expect(octane.waitForTestResults('79', { timeoutMs: 0 })).rejects.toThrow(
      /not processed .* within 0 s \(still queued\)/,
    );
  });

  it('names the fields tests have in this workspace', async () => {
    const { octane, calls } = client({
      [`GET ${WS}/metadata/fields?query=${encodeURIComponent(`"entity_name EQ 'test_manual'"`)}`]: {
        body: {
          data: [
            { name: 'name', label: 'Name', required: true, editable: true },
            { name: 'id', editable: false },
          ],
        },
      },
    });
    expect(await octane.testFields('manual')).toEqual([
      { name: 'name', label: 'Name', required: true, editable: true },
      { name: 'id', label: 'id', required: false, editable: false },
    ]);
    expect(calls.at(-1)!.method).toBe('GET');
  });
});
