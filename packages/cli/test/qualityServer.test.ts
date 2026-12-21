import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  IntegrationError,
  type JiraClient,
  type JiraIssue,
  MemoryCredentialStore,
} from '@comdirect-qa/cova-integrations';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Connections } from '../src/quality/connections.js';
import type { StudioServices } from '../src/server/api.js';
import { type QualityServices, qualityServices } from '../src/server/quality.js';
import { startStudioServer, type StudioServer } from '../src/server/server.js';
import type { ProjectInfo, Workspace } from '../src/workspace.js';

let dir: string;
let quality: QualityServices;

const CAPABILITIES = `prefix: SHOP
capabilities:
  cart:
    title: Cart
    jira:
      components: [Cart]
    confluence: ['12345']
  checkout:
    title: Checkout
`;

const caseBody = {
  title: 'A customer can add a product to the cart',
  capability: 'cart',
  kind: 'automated',
  priority: 'high',
  regression: true,
  status: 'reviewed',
  specs: ['spec/web/cart.spec.ts#adds a product'],
  tags: [],
  jira: ['SHOP-101'],
  preconditions: ['logged in'],
  steps: ['Add the backpack', ' ', 'Open the cart'],
  expectedResults: ['the cart shows the backpack'],
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-quality-server-'));
  const project: ProjectInfo = { name: 'shop', root: path.join(dir, 'projects', 'shop') };
  fs.mkdirSync(path.join(project.root, 'qa', 'library'), { recursive: true });
  fs.writeFileSync(path.join(project.root, 'qa', 'library', 'capabilities.yml'), CAPABILITIES);
  const workspace: Workspace = { root: dir, projects: [project] };
  quality = qualityServices({
    root: dir,
    workspace: () => workspace,
    find: (name) => {
      if (name !== 'shop') {
        throw new Error(`no project ${name}`);
      }
      return project;
    },
    connections: new Connections({
      root: dir,
      env: {},
      settingsFile: path.join(dir, 'home', 'settings.json'),
      store: new MemoryCredentialStore(),
    }),
  });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('qualityServices', () => {
  it('creates, edits and moves library cases', async () => {
    const empty = await quality.library('shop');
    expect(empty).toMatchObject({ exists: true, prefix: 'SHOP', nextId: 'SHOP-TC-0001', cases: [] });
    expect(empty.octaneLink).toBeUndefined();

    expect(await quality.saveCase('shop', caseBody)).toEqual({
      id: 'SHOP-TC-0001',
      file: 'qa/library/cart/SHOP-TC-0001.md',
    });
    const [created] = (await quality.library('shop')).cases;
    expect(created).toMatchObject({
      id: 'SHOP-TC-0001',
      steps: ['Add the backpack', 'Open the cart'],
      specs: [{ file: 'spec/web/cart.spec.ts', test: 'adds a product' }],
      drift: false,
    });

    await quality.saveCase('shop', {
      ...caseBody,
      id: 'SHOP-TC-0001',
      capability: 'checkout',
      title: 'Renamed',
    });
    const root = path.join(dir, 'projects', 'shop', 'qa', 'library');
    expect(fs.existsSync(path.join(root, 'cart', 'SHOP-TC-0001.md'))).toBe(false);
    expect(fs.readFileSync(path.join(root, 'checkout', 'SHOP-TC-0001.md'), 'utf8')).toContain('Renamed');
    expect((await quality.saveCase('shop', caseBody)).id).toBe('SHOP-TC-0002');
  });

  it('refuses what a case must not be', async () => {
    await expect(quality.saveCase('shop', { ...caseBody, capability: 'nope' })).rejects.toMatchObject({
      status: 400,
    });
    await expect(quality.saveCase('shop', { ...caseBody, kind: 'robot' })).rejects.toMatchObject({
      status: 400,
    });
    await expect(quality.saveCase('shop', { ...caseBody, status: 'published' })).rejects.toThrow(
      /Publish to Octane/,
    );
    await expect(quality.saveCase('shop', { ...caseBody, id: 'SHOP-TC-0042' })).rejects.toMatchObject({
      status: 404,
    });
    await expect(quality.publishCase('shop', { id: 'SHOP-TC-0042' })).rejects.toMatchObject({ status: 404 });
  });

  it('saves a release and evaluates its gate without connected tools', async () => {
    await quality.saveCase('shop', caseBody);
    expect(
      await quality.saveRelease({
        version: '2026.12',
        stage: 'abn',
        tickets: ['SHOP-101'],
        cases: ['SHOP-TC-0001', 'SHOP-TC-0001'],
        created: '2026-12-01',
      }),
    ).toEqual({ file: 'qa/releases/2026.12.yml' });
    expect((await quality.releases()).releases).toMatchObject([
      { version: '2026.12', cases: ['SHOP-TC-0001'], created: '2026-12-01' },
    ]);
    await expect(quality.saveRelease({ version: '', cases: [] })).rejects.toMatchObject({ status: 400 });

    const gate = await quality.gate('2026.12');
    expect(gate.verdict).toBe('no-go');
    expect(gate.checks.find((check) => check.id === 'octane-record')).toMatchObject({
      status: 'fail',
      items: ['SHOP-TC-0001'],
    });
    expect(gate.checks.find((check) => check.id === 'jenkins')?.status).toBe('skip');
    expect(gate.markdown).toContain('# Release 2026.12 – NO-GO');
    await expect(quality.gate('2027.1')).rejects.toMatchObject({ status: 404 });

    expect((await quality.trace()).rows.map((row) => row.id)).toEqual(['SHOP-TC-0001']);
    expect(await quality.jenkins()).toEqual({ builds: [] });
    await expect(quality.fixVersions()).rejects.toMatchObject({ status: 400 });
    await expect(quality.suggestScope({ jira: 'shop', version: '1' })).rejects.toMatchObject({ status: 400 });
  });

  it('lists the manual cases of the library or a release without Octane', async () => {
    await quality.saveCase('shop', caseBody);
    await quality.saveCase('shop', { ...caseBody, kind: 'manual', title: 'Pay by invoice' });
    await quality.saveRelease({ version: '2026.12', stage: 'abn', cases: ['SHOP-TC-0002'] });
    const library = await quality.manual({});
    expect(library).toMatchObject({ scope: 'library', octane: 'not connected' });
    expect(library.cases.map((entry) => [entry.id, entry.state])).toEqual([
      ['SHOP-TC-0002', 'not-in-octane'],
    ]);
    expect(await quality.manual({ version: '2026.12' })).toMatchObject({ scope: '2026.12', stage: 'abn' });
    await expect(quality.manual({ version: '2027.1' })).rejects.toMatchObject({ status: 404 });
    await expect(quality.manual({ stage: 'A B' })).rejects.toMatchObject({ status: 400 });
  });

  it('saves connections and never answers with a token', async () => {
    const info = await quality.saveConnection({
      service: 'jenkins',
      values: {
        JENKINS_URL: 'https://jenkins.example.test',
        JENKINS_USER: 'tester',
        JENKINS_JOB: 'cova/main',
      },
      secret: 'very-secret',
    });
    expect(info.services.find((service) => service.service === 'jenkins')?.configured).toBe(true);
    expect(JSON.stringify(info)).not.toContain('very-secret');
    await expect(quality.saveConnection({ service: 'ftp' })).rejects.toMatchObject({ status: 400 });
    await expect(quality.saveConnection({ service: 'jira', values: { JIRA_URL: 1 } })).rejects.toMatchObject({
      status: 400,
    });
    const forgotten = await quality.forgetConnection({ service: 'jenkins' });
    expect(forgotten.services.find((service) => service.service === 'jenkins')?.secret.set).toBe(false);
  });
});

describe('my tickets', () => {
  const issue = (key: string, epic?: string): JiraIssue => ({
    key,
    id: key,
    summary: `Summary of ${key}`,
    type: 'Story',
    status: 'In Progress',
    statusCategory: 'indeterminate',
    components: [],
    labels: [],
    fixVersions: ['2026.12'],
    url: `https://jira.placeholder.invalid/browse/${key}`,
    ...(epic ? { epic } : {}),
  });

  const withJira = (values: Record<string, string>, jira: Partial<JiraClient>) => {
    const connections = new Connections({
      root: dir,
      env: values,
      settingsFile: path.join(dir, 'home', 'settings.json'),
      store: new MemoryCredentialStore(),
    });
    vi.spyOn(connections, 'jira').mockResolvedValue(jira as JiraClient);
    const workspace: Workspace = {
      root: dir,
      projects: [{ name: 'shop', root: path.join(dir, 'projects', 'shop') }],
    };
    return qualityServices({
      root: dir,
      workspace: () => workspace,
      find: () => workspace.projects[0]!,
      connections,
    });
  };

  it('lists my tickets with the FA of their epic and their progress', async () => {
    await quality.saveCase('shop', caseBody);
    await quality.saveCase('shop', { ...caseBody, kind: 'manual', specs: [] });
    await quality.saveCase('shop', { ...caseBody, jira: ['SHOP-102'], status: 'obsolete' });
    const myTickets = vi
      .fn()
      .mockResolvedValue([issue('SHOP-101', 'SHOP-90'), issue('SHOP-102'), issue('SHOP-103', 'SHOP-91')]);
    const requirementPages = vi.fn(async (epic: string) => {
      if (epic === 'SHOP-91') {
        throw new Error('403');
      }
      return [{ title: 'FA Cart', url: 'https://wiki.placeholder.invalid/pages/viewpage.action?pageId=1' }];
    });
    const services = withJira({ JIRA_PROJECT: 'SHOP' }, { myTickets, requirementPages });

    const info = await services.myTickets({ fixVersion: ' 2026.12 ' });
    expect(myTickets).toHaveBeenCalledWith({
      testLeadField: 'Test-Verantwortlicher',
      projectKey: 'SHOP',
      fixVersion: '2026.12',
    });
    expect(info).toMatchObject({
      field: 'Test-Verantwortlicher',
      project: 'SHOP',
      fixVersion: '2026.12',
      warning: 'Could not read the Confluence links of SHOP-91.',
    });
    expect(info.tickets.map((ticket) => [ticket.key, ticket.requirements.length, ticket.progress])).toEqual([
      ['SHOP-101', 1, { cases: 2, inOctane: 0, automated: 1 }],
      ['SHOP-102', 0, { cases: 0, inOctane: 0, automated: 0 }],
      ['SHOP-103', 0, { cases: 0, inOctane: 0, automated: 0 }],
    ]);
    expect(info.tickets[0]).toMatchObject({ epic: 'SHOP-90', done: false, type: 'Story' });
  });

  it('opens one ticket with its description, FA and cases', async () => {
    await quality.saveCase('shop', caseBody);
    await quality.saveCase('shop', { ...caseBody, jira: ['SHOP-999'] });
    const ticket = vi.fn().mockResolvedValue({ ...issue('SHOP-101', 'SHOP-90'), description: 'h2. Goal' });
    const requirementPages = vi.fn().mockRejectedValue(new Error('403'));
    const services = withJira({}, { ticket, requirementPages });
    const detail = await services.ticket('SHOP-101');
    expect(detail).toMatchObject({
      description: 'h2. Goal',
      ticket: { key: 'SHOP-101', epic: 'SHOP-90', requirements: [], progress: { cases: 1 } },
      warning: 'Could not read the Confluence links of SHOP-90: 403',
    });
    expect(detail.cases.map((testCase) => [testCase.id, testCase.project, testCase.drift])).toEqual([
      ['SHOP-TC-0001', 'shop', false],
    ]);
    // regression + high, no Screenplay folder, no review yet: 5 points, but it already has a spec
    expect(detail.automation).toEqual([
      expect.objectContaining({
        id: 'SHOP-TC-0001',
        score: 5,
        excluded: 'already automated',
        suggested: false,
      }),
    ]);
    await expect(services.ticket('shop-1')).rejects.toMatchObject({ status: 400 });
  });

  it('takes the test lead field from the connection', async () => {
    const myTickets = vi.fn().mockResolvedValue([]);
    const services = withJira({ JIRA_TEST_LEAD_FIELD: 'QA owner' }, { myTickets });
    expect(await services.myTickets({})).toEqual({ field: 'QA owner', tickets: [] });
    expect(myTickets).toHaveBeenCalledWith({ testLeadField: 'QA owner' });
  });
});

describe('the quality API', () => {
  let studio: StudioServer;
  const calls: string[] = [];

  beforeEach(async () => {
    calls.length = 0;
    const fake = new Proxy({} as QualityServices, {
      get:
        (_target, name: string) =>
        async (...args: unknown[]) => {
          calls.push(`${name} ${JSON.stringify(args)}`);
          if (name === 'testConnection') {
            throw new IntegrationError('Jira answered 401', 'Jira');
          }
          return { ok: name };
        },
    });
    const services = { quality: fake } as unknown as StudioServices;
    studio = await startStudioServer({ root: dir, services, token: 'tok' });
  });
  afterEach(() => studio.close());

  const call = async (urlPath: string, body?: unknown) => {
    const response = await fetch(new URL(urlPath, studio.url), {
      method: body ? 'POST' : 'GET',
      headers: { cookie: 'cova_session=tok', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };

  it('routes every quality endpoint to its service', async () => {
    expect(await call('/api/connections')).toEqual({ status: 200, body: { ok: 'connections' } });
    expect((await call('/api/connections', { service: 'jira' })).status).toBe(202);
    expect((await call('/api/connections/forget', { service: 'jira' })).body).toEqual({
      ok: 'forgetConnection',
    });
    expect((await call('/api/projects/shop/library')).body).toEqual({ ok: 'library' });
    await call('/api/projects/shop/library/cases', { title: 'x' });
    await call('/api/projects/shop/library/publish', { id: 'SHOP-TC-0001' });
    await call('/api/releases');
    await call('/api/releases', { version: '1' });
    await call('/api/releases/suggest', { jira: 'SHOP', version: '1' });
    await call('/api/releases/gate?version=2026.12');
    await call('/api/jira/versions?project=SHOP');
    await call('/api/trace');
    await call('/api/jenkins');
    await call('/api/manual?version=2026.12&stage=abn');
    await call('/api/tickets');
    await call('/api/tickets?fixVersion=2026.12');
    await call('/api/tickets/SHOP-101');
    expect(calls).toEqual([
      'connections []',
      'saveConnection [{"service":"jira"}]',
      'forgetConnection [{"service":"jira"}]',
      'library ["shop"]',
      'saveCase ["shop",{"title":"x"}]',
      'publishCase ["shop",{"id":"SHOP-TC-0001"}]',
      'releases []',
      'saveRelease [{"version":"1"}]',
      'suggestScope [{"jira":"SHOP","version":"1"}]',
      'gate ["2026.12"]',
      'fixVersions ["SHOP"]',
      'trace []',
      'jenkins []',
      'manual [{"version":"2026.12","stage":"abn"}]',
      'myTickets [{}]',
      'myTickets [{"fixVersion":"2026.12"}]',
      'ticket ["SHOP-101"]',
    ]);
  });

  it('asks for the version of a gate and answers a failing tool with 502', async () => {
    expect((await call('/api/releases/gate')).status).toBe(400);
    expect(await call('/api/connections/test', { service: 'jira' })).toEqual({
      status: 502,
      body: { error: 'Jira answered 401' },
    });
  });
});
