import { IntegrationError } from './errors.js';
import { baseUrlOf, type Fetch, HttpClient, type Log } from './http.js';

export interface OctaneSettings {
  /** Base URL without trailing slash and without `/ui`, e.g. `https://octane.example.com`. */
  baseUrl: string;
  sharedSpaceId: string;
  workspaceId: string;
  /** Client id of the API access key. */
  clientId: string;
  /** Client secret of the API access key. */
  clientSecret: string;
}

export const OCTANE_VARIABLES = [
  'OCTANE_URL',
  'OCTANE_SHARED_SPACE',
  'OCTANE_WORKSPACE',
  'OCTANE_CLIENT_ID',
  'OCTANE_CLIENT_SECRET',
];

/**
 * Octane settings from `OCTANE_URL`, `OCTANE_SHARED_SPACE`, `OCTANE_WORKSPACE`, `OCTANE_CLIENT_ID` and
 * `OCTANE_CLIENT_SECRET`. A browser URL (`…/ui/?p=1001/1002`) also gives the shared space and workspace ids.
 * `stored` (e.g. from the credential store) is used for what the environment does not set.
 */
export function octaneSettings(
  env: NodeJS.ProcessEnv = process.env,
  stored: { clientId?: string; clientSecret?: string } = {},
): OctaneSettings {
  const raw = env.OCTANE_URL?.trim();
  if (!raw) {
    throw new IntegrationError('OCTANE_URL is not set (e.g. https://octane.example.com).', 'Octane');
  }
  const fromUrl = /[?&]p=(\d+)\/(\d+)/.exec(raw);
  const sharedSpaceId = env.OCTANE_SHARED_SPACE?.trim() || fromUrl?.[1];
  const workspaceId = env.OCTANE_WORKSPACE?.trim() || fromUrl?.[2];
  if (!sharedSpaceId || !workspaceId) {
    throw new IntegrationError(
      'OCTANE_SHARED_SPACE and OCTANE_WORKSPACE are not set – or use the browser URL with ?p=<space>/<workspace> ' +
        'as OCTANE_URL.',
      'Octane',
    );
  }
  const clientId = env.OCTANE_CLIENT_ID?.trim() || stored.clientId?.trim();
  const clientSecret = env.OCTANE_CLIENT_SECRET?.trim() || stored.clientSecret?.trim();
  if (!clientId || !clientSecret) {
    throw new IntegrationError(
      'No Octane API key: enter client id and secret in the COVA settings (or set OCTANE_CLIENT_ID and ' +
        'OCTANE_CLIENT_SECRET).',
      'Octane',
    );
  }
  const baseUrl = baseUrlOf(raw.replace(/[?#].*$/, ''), 'OCTANE_URL', 'Octane').replace(/\/ui$/, '');
  return { baseUrl, sharedSpaceId, workspaceId, clientId, clientSecret };
}

export type OctaneTestKind = 'manual' | 'automated';

/** The fields of a test COVA writes, see {@link OctaneTestInput}. */
export const OCTANE_TEST_FIELDS: Record<OctaneTestKind, string[]> = {
  manual: ['name', 'description', 'product_areas'],
  automated: ['name', 'description', 'product_areas', 'component', 'package', 'class_name'],
};

/** A field of an entity, from Octane's metadata. */
export interface OctaneField {
  name: string;
  label: string;
  required: boolean;
  editable: boolean;
}

/** One line of a manual test script. */
export interface OctaneStep {
  /** `step`: an action; `validation`: a check (`- ?` in Octane); `call`: calls another test (`- @<id>`). */
  kind: 'step' | 'validation' | 'call';
  text: string;
}

/** A reference to another entity (application module, release, phase …). */
export interface OctaneRef {
  id: string;
  name?: string;
}

export interface OctaneTest {
  id: string;
  kind: OctaneTestKind;
  name: string;
  /** Description as plain text. */
  description: string;
  /** Description as Octane stores it (HTML). */
  descriptionHtml: string;
  /** Application modules (`product_areas`). */
  applicationModules: OctaneRef[];
  phase?: OctaneRef;
  /** Manual tests: the script. Automated tests: empty. */
  steps: OctaneStep[];
  /** Automated tests: how Octane matches results (`component`, `package`, `class_name`, `name`). */
  component?: string;
  package?: string;
  className?: string;
  lastModified?: string;
  /** Browser URL of the test. */
  url: string;
}

/** What COVA writes into an Octane test. */
export interface OctaneTestInput {
  name: string;
  /** Plain text; paragraphs become `<p>`. */
  description?: string;
  /** Manual tests: the script, replaces the current one. */
  steps?: OctaneStep[];
  /** Ids of application modules (`product_area`). */
  applicationModules?: string[];
  /** Automated tests: identity Octane matches results by. */
  component?: string;
  package?: string;
  className?: string;
  /** Comment of the script revision. */
  comment?: string;
}

export interface OctaneRun {
  id: string;
  name: string;
  /** `Passed`, `Failed`, `Blocked`, `Skipped`, `Not Completed`, `Planned` … */
  status: string;
  started?: string;
  release?: string;
  /** Environment taxonomies of the run, e.g. `Stage: ABN`. */
  environment: string[];
  kind: OctaneTestKind;
}

export interface OctaneDefect {
  id: string;
  name: string;
  /** Phase, e.g. `New`, `Opened`, `Fixed`, `Closed`. */
  phase: string;
  severity?: string;
  priority?: string;
  url: string;
}

/** One automated result for {@link OctaneClient.pushTestResults}. */
export interface OctaneResultRun {
  /** Matched with the automated test's `component` / `package` / `class_name` / `name`. */
  module?: string;
  package?: string;
  className?: string;
  name: string;
  status: 'Passed' | 'Failed' | 'Skipped';
  durationMs: number;
  /** Start time; default: now. */
  started?: Date;
  error?: { type?: string; message: string; details?: string };
  /** Link to the report of this run (e.g. the Jenkins build). */
  externalReportUrl?: string;
}

export interface OctaneResults {
  runs: OctaneResultRun[];
  /** Release name the runs belong to. */
  release?: string;
  /** Environment taxonomies, e.g. `{ Stage: 'ABN', Browser: 'Chromium' }`. */
  environment?: Record<string, string>;
  /** Ids of application modules the runs' tests belong to. */
  applicationModules?: string[];
}

/** Processing state of pushed results. */
export interface OctaneResultStatus {
  id: string;
  /** `queued`, `running`, `success`, `warning`, `failed`. */
  status: string;
  errorDetails?: string;
}

interface Entity {
  id: string;
  type?: string;
  name?: string;
  logical_name?: string;
  [field: string]: unknown;
}

interface Collection {
  data: Entity[];
  total_count?: number;
}

function ref(value: unknown): OctaneRef | undefined {
  const entity = value as Entity | null | undefined;
  return entity?.id ? { id: String(entity.id), name: entity.name } : undefined;
}

function refs(value: unknown): OctaneRef[] {
  return ((value as Collection | null | undefined)?.data ?? []).map((entity) => ({
    id: String(entity.id),
    name: entity.name,
  }));
}

function listName(value: unknown): string | undefined {
  const node = value as Entity | null | undefined;
  return node?.name ?? node?.logical_name?.split('.').pop();
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Plain text → the HTML Octane keeps in `description`. */
export function textToHtml(text: string): string {
  const paragraphs = text
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeXml(paragraph).replace(/\r?\n/g, '<br />')}</p>`);
  return `<html><body>${paragraphs.join('')}</body></html>`;
}

/** Octane's description HTML → plain text. */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Octane's manual test script (`- action`, `- ?validation`, `- @<test id>`) → steps. */
export function parseScript(script: string): OctaneStep[] {
  return script
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('-'))
    .map((line) => line.replace(/^-\s*/, ''))
    .map((line): OctaneStep => {
      if (line.startsWith('?')) {
        return { kind: 'validation', text: line.slice(1).trim() };
      }
      if (line.startsWith('@')) {
        return { kind: 'call', text: line.slice(1).trim() };
      }
      return { kind: 'step', text: line };
    })
    .filter((step) => step.text);
}

/** Steps → Octane's manual test script. Line breaks inside a step become spaces. */
export function formatScript(steps: readonly OctaneStep[]): string {
  const prefix = { step: '', validation: '?', call: '@' };
  return steps
    .map((step) => `- ${prefix[step.kind]}${step.text.replace(/\s*\r?\n\s*/g, ' ').trim()}`)
    .join('\n');
}

/** The XML Octane's `test-results` endpoint takes. */
export function testResultsXml(results: OctaneResults, now: () => Date = () => new Date()): string {
  const attribute = (name: string, value: string | number | undefined) =>
    value === undefined || value === '' ? '' : ` ${name}="${escapeXml(String(value))}"`;
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<test_result>'];
  if (results.release) {
    lines.push(`  <release${attribute('name', results.release)}/>`);
  }
  if (results.applicationModules?.length) {
    lines.push('  <product_areas>');
    lines.push(...results.applicationModules.map((id) => `    <product_area_ref${attribute('id', id)}/>`));
    lines.push('  </product_areas>');
  }
  const environment = Object.entries(results.environment ?? {});
  if (environment.length) {
    lines.push('  <environment>');
    lines.push(
      ...environment.map(
        ([type, value]) => `    <taxonomy${attribute('type', type)}${attribute('value', value)}/>`,
      ),
    );
    lines.push('  </environment>');
  }
  lines.push('  <test_runs>');
  for (const run of results.runs) {
    const attributes =
      attribute('module', run.module) +
      attribute('package', run.package) +
      attribute('class', run.className) +
      attribute('name', run.name) +
      attribute('duration', Math.round(run.durationMs)) +
      attribute('status', run.status) +
      attribute('started', (run.started ?? now()).getTime()) +
      attribute('external_report_url', run.externalReportUrl);
    if (run.error) {
      lines.push(`    <test_run${attributes}>`);
      lines.push(
        `      <error${attribute('type', run.error.type ?? 'Error')}${attribute('message', run.error.message)}>` +
          `${escapeXml(run.error.details ?? '')}</error>`,
      );
      lines.push('    </test_run>');
    } else {
      lines.push(`    <test_run${attributes}/>`);
    }
  }
  lines.push('  </test_runs>', '</test_result>');
  return lines.join('\n');
}

/** The identity fields of a result run that make Octane match it to `test` (an automated test). */
export function runIdentity(
  test: OctaneTest,
): Pick<OctaneResultRun, 'module' | 'package' | 'className' | 'name'> {
  return { module: test.component, package: test.package, className: test.className, name: test.name };
}

/** Fetching `test={…}` for many ids at once makes the URL too long; this many ids go into one query. */
const IDS_PER_QUERY = 50;

function idQuery(ids: readonly string[]): string {
  return ids.map((id) => `id EQ ${Number(id)}`).join('||');
}

function checkId(id: string): string {
  if (!/^\d+$/.test(String(id).trim())) {
    throw new IntegrationError(`"${id}" is not an Octane id (a number).`, 'Octane');
  }
  return String(id).trim();
}

export interface OctaneClientOptions {
  fetchImpl?: Fetch;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  log?: Log;
  /**
   * Field of a defect that references the tests it is linked to, used by {@link OctaneClient.defectsOfTests}.
   * Default `test`; check it in your Octane (REST metadata of `defect`).
   */
  defectTestField?: string;
  /**
   * Results are written to Octane only from Jenkins: {@link OctaneClient.pushTestResults} refuses to run when `CI` is
   * not set. `true` allows it anyway (tests, a sandbox workspace).
   */
  allowResultsOutsideCi?: boolean;
  /** Waits between polls of {@link OctaneClient.waitForTestResults}; injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * ALM Octane REST API with an API access key (client id / secret) for one shared space and workspace: tests (manual
 * and automated), their scripts, latest runs, linked defects and the push of automated results.
 */
export class OctaneClient {
  private readonly http: HttpClient;
  /** Grows with the session cookie values, which must not appear in messages either. */
  private readonly secrets: string[];
  private cookie: string | undefined;
  private signingIn: Promise<void> | undefined;
  private readonly env: NodeJS.ProcessEnv;

  constructor(
    private readonly settings: OctaneSettings,
    private readonly options: OctaneClientOptions = {},
  ) {
    this.secrets = [settings.clientSecret];
    this.env = options.env ?? process.env;
    this.http = new HttpClient({
      service: 'Octane',
      baseUrl: settings.baseUrl,
      headers: (): Record<string, string> => (this.cookie ? { Cookie: this.cookie } : {}),
      secrets: this.secrets,
      hints: {
        401: 'check the Octane API key (client id and secret); it may have been deleted or have expired.',
        403: 'the API key may not do this – it needs a role in the workspace that allows it.',
      },
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
      env: options.env,
      log: options.log,
    });
  }

  private get workspace(): string {
    return `/api/shared_spaces/${encodeURIComponent(this.settings.sharedSpaceId)}/workspaces/${encodeURIComponent(this.settings.workspaceId)}`;
  }

  /** Browser URL of an entity. */
  entityUrl(type: 'test' | 'run' | 'defect', id: string): string {
    return `${this.settings.baseUrl}/ui/?p=${this.settings.sharedSpaceId}/${this.settings.workspaceId}#/entity-navigation?entityType=${type}&id=${id}`;
  }

  /** Signs in with the API key; the session cookie is kept for the next requests. */
  async signIn(): Promise<void> {
    this.signingIn ??= (async () => {
      this.cookie = undefined;
      const response = await this.http.send('POST', '/authentication/sign_in', {
        body: { client_id: this.settings.clientId, client_secret: this.settings.clientSecret },
        what: 'Octane sign-in',
      });
      const cookies = response.headers.getSetCookie().map((cookie) => cookie.split(';')[0]);
      if (cookies.length === 0) {
        throw this.http.error('Octane sign-in: no session cookie in the answer – a proxy may be in between.');
      }
      this.secrets.push(...cookies.map((cookie) => cookie.slice(cookie.indexOf('=') + 1)));
      this.cookie = cookies.join('; ');
    })().finally(() => {
      this.signingIn = undefined;
    });
    return this.signingIn;
  }

  /** Ends the session. */
  async signOut(): Promise<void> {
    if (this.cookie) {
      await this.http.send('POST', '/authentication/sign_out', { what: 'Octane sign-out' });
      this.cookie = undefined;
    }
  }

  /** A request in the session; signs in first and once more when the session has expired. */
  private async call<T>(request: () => Promise<T>): Promise<T> {
    if (!this.cookie) {
      await this.signIn();
    }
    try {
      return await request();
    } catch (error) {
      if (error instanceof IntegrationError && error.status === 401) {
        await this.signIn();
        return request();
      }
      throw error;
    }
  }

  private json<T>(method: string, path: string, body?: unknown, what?: string): Promise<T> {
    return this.call(() => this.http.json<T>(method, `${this.workspace}${path}`, { body, what }));
  }

  /** A connection test: the workspace's name. */
  async workspaceName(): Promise<string> {
    const workspace = await this.call(() =>
      this.http.json<Entity>(
        'GET',
        `/api/shared_spaces/${encodeURIComponent(this.settings.sharedSpaceId)}/workspaces/${encodeURIComponent(this.settings.workspaceId)}`,
        { what: 'Octane workspace' },
      ),
    );
    return workspace.name ?? this.settings.workspaceId;
  }

  /** The fields tests of a kind have in this workspace. */
  async testFields(kind: OctaneTestKind): Promise<OctaneField[]> {
    const query = encodeURIComponent(`"entity_name EQ 'test_${kind}'"`);
    const { data } = await this.json<Collection>(
      'GET',
      `/metadata/fields?query=${query}`,
      undefined,
      `Octane fields of ${kind} tests`,
    );
    return data.map((field) => ({
      name: String(field.name),
      label: String(field.label ?? field.name),
      required: field.required === true,
      editable: field.editable !== false,
    }));
  }

  /** A manual or automated test by id, with its script for manual tests. */
  async getTest(id: string): Promise<OctaneTest> {
    const testId = checkId(id);
    const base = await this.json<Entity>(
      'GET',
      `/tests/${testId}?fields=subtype`,
      undefined,
      `Octane test ${testId}`,
    );
    const kind = this.kindOf(base.subtype, testId);
    if (kind === 'manual') {
      const entity = await this.json<Entity>(
        'GET',
        `/manual_tests/${testId}?fields=name,description,product_areas,phase,last_modified`,
        undefined,
        `Octane test ${testId}`,
      );
      const script = await this.json<{ script?: string }>(
        'GET',
        `/tests/${testId}/script`,
        undefined,
        `Script of Octane test ${testId}`,
      );
      return this.toTest(entity, 'manual', parseScript(script.script ?? ''));
    }
    const entity = await this.json<Entity>(
      'GET',
      `/automated_tests/${testId}?fields=name,description,product_areas,phase,last_modified,component,package,class_name`,
      undefined,
      `Octane test ${testId}`,
    );
    return this.toTest(entity, 'automated', []);
  }

  /** Creates a manual or automated test; returns it as Octane has it now. */
  async createTest(kind: OctaneTestKind, input: OctaneTestInput): Promise<OctaneTest> {
    const created = await this.json<Collection>(
      'POST',
      `/${kind}_tests`,
      { data: [this.toEntity(kind, input)] },
      `Creating the Octane test "${input.name}"`,
    );
    const id = created.data[0]?.id;
    if (!id) {
      throw this.http.error(`Creating the Octane test "${input.name}": Octane returned no id.`);
    }
    if (kind === 'manual' && input.steps) {
      await this.writeScript(String(id), input.steps, input.comment);
    }
    return this.getTest(String(id));
  }

  /** Updates name, description, application modules (and the script of a manual test); returns the test. */
  async updateTest(id: string, input: OctaneTestInput): Promise<OctaneTest> {
    const current = await this.getTest(id);
    await this.json<Entity>(
      'PUT',
      `/${current.kind}_tests/${current.id}`,
      this.toEntity(current.kind, input),
      `Updating Octane test ${current.id}`,
    );
    if (current.kind === 'manual' && input.steps) {
      await this.writeScript(current.id, input.steps, input.comment);
    }
    return this.getTest(current.id);
  }

  private async writeScript(
    id: string,
    steps: readonly OctaneStep[],
    comment = 'Updated by COVA',
  ): Promise<void> {
    await this.json(
      'PUT',
      `/tests/${id}/script`,
      { script: formatScript(steps), comment, revision_type: 'Minor' },
      `Writing the script of Octane test ${id}`,
    );
  }

  /** The latest runs of a test, newest first. */
  async latestRuns(testId: string, limit = 5): Promise<OctaneRun[]> {
    const id = checkId(testId);
    const query = encodeURIComponent(`"test={id EQ ${id}}"`);
    const runs = await this.json<Collection>(
      'GET',
      `/runs?query=${query}&order_by=-id&limit=${limit}&fields=name,subtype,native_status,started,release,taxonomies`,
      undefined,
      `Runs of Octane test ${id}`,
    );
    return runs.data.map((run) => ({
      id: String(run.id),
      name: run.name ?? '',
      status: listName(run.native_status) ?? '?',
      started: (run.started as string | undefined) ?? undefined,
      release: ref(run.release)?.name,
      environment: ((run.taxonomies as Collection | undefined)?.data ?? []).map((taxonomy) => {
        const type = ref(taxonomy.parent)?.name;
        return type ? `${type}: ${taxonomy.name}` : String(taxonomy.name);
      }),
      kind: run.subtype === 'run_manual' ? 'manual' : 'automated',
    }));
  }

  /** Defects linked to any of the tests, each once. */
  async defectsOfTests(testIds: readonly string[]): Promise<OctaneDefect[]> {
    const ids = [...new Set(testIds.map(checkId))];
    const field = this.options.defectTestField ?? 'test';
    const defects = new Map<string, OctaneDefect>();
    for (let start = 0; start < ids.length; start += IDS_PER_QUERY) {
      const query = encodeURIComponent(`"${field}={${idQuery(ids.slice(start, start + IDS_PER_QUERY))}}"`);
      const page = await this.json<Collection>(
        'GET',
        `/defects?query=${query}&fields=name,phase,severity,priority&limit=1000`,
        undefined,
        'Defects of Octane tests',
      );
      for (const defect of page.data) {
        defects.set(String(defect.id), {
          id: String(defect.id),
          name: defect.name ?? '',
          phase: listName(defect.phase) ?? '?',
          severity: listName(defect.severity),
          priority: listName(defect.priority),
          url: this.entityUrl('defect', String(defect.id)),
        });
      }
    }
    return [...defects.values()];
  }

  /**
   * Sends automated results to Octane (for `cova octane push` on Jenkins); returns the id to follow the processing
   * with {@link waitForTestResults}. Refuses to run outside CI unless `allowResultsOutsideCi` is set.
   */
  async pushTestResults(results: OctaneResults): Promise<OctaneResultStatus> {
    if (!this.env.CI && !this.options.allowResultsOutsideCi) {
      throw new IntegrationError(
        'Results are written to Octane only from Jenkins (CI is not set) – run `cova octane push` in the pipeline.',
        'Octane',
      );
    }
    if (results.runs.length === 0) {
      throw new IntegrationError('No test results to send to Octane.', 'Octane');
    }
    const status = await this.call(() =>
      this.http.json<Entity>('POST', `${this.workspace}/test-results`, {
        body: testResultsXml(results),
        contentType: 'application/xml',
        what: 'Sending test results to Octane',
      }),
    );
    return this.toResultStatus(status);
  }

  async testResultStatus(id: string): Promise<OctaneResultStatus> {
    const status = await this.json<Entity>(
      'GET',
      `/test-results/${checkId(id)}`,
      undefined,
      'Octane test result status',
    );
    return this.toResultStatus(status);
  }

  /** Polls until Octane has processed pushed results (`success`, `warning` or `failed`). */
  async waitForTestResults(
    id: string,
    { timeoutMs = 120_000, intervalMs = 2_000 }: { timeoutMs?: number; intervalMs?: number } = {},
  ): Promise<OctaneResultStatus> {
    const sleep =
      this.options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const status = await this.testResultStatus(id);
      if (!['queued', 'running'].includes(status.status)) {
        return status;
      }
      if (Date.now() >= deadline) {
        throw this.http.error(
          `Octane has not processed the test results ${id} within ${Math.round(timeoutMs / 1000)} s (still ${status.status}).`,
        );
      }
      await sleep(intervalMs);
    }
  }

  private toResultStatus(entity: Entity): OctaneResultStatus {
    return {
      id: String(entity.id),
      status: String(entity.status ?? 'unknown'),
      errorDetails: (entity.errorDetails as string | undefined) ?? undefined,
    };
  }

  private kindOf(subtype: unknown, id: string): OctaneTestKind {
    if (subtype === 'test_manual') {
      return 'manual';
    }
    if (subtype === 'test_automated') {
      return 'automated';
    }
    throw new IntegrationError(
      `Octane test ${id} is a ${String(subtype ?? 'test')} – COVA handles manual and automated tests only.`,
      'Octane',
    );
  }

  private toTest(entity: Entity, kind: OctaneTestKind, steps: OctaneStep[]): OctaneTest {
    const html = (entity.description as string | null | undefined) ?? '';
    return {
      id: String(entity.id),
      kind,
      name: entity.name ?? '',
      description: htmlToText(html),
      descriptionHtml: html,
      applicationModules: refs(entity.product_areas),
      phase: ref(entity.phase),
      steps,
      component: (entity.component as string | null | undefined) ?? undefined,
      package: (entity.package as string | null | undefined) ?? undefined,
      className: (entity.class_name as string | null | undefined) ?? undefined,
      lastModified: (entity.last_modified as string | undefined) ?? undefined,
      url: this.entityUrl('test', String(entity.id)),
    };
  }

  private toEntity(kind: OctaneTestKind, input: OctaneTestInput): Record<string, unknown> {
    const entity: Record<string, unknown> = { name: input.name };
    if (input.description !== undefined) {
      entity.description = textToHtml(input.description);
    }
    if (input.applicationModules) {
      entity.product_areas = {
        data: input.applicationModules.map((id) => ({ type: 'product_area', id: checkId(id) })),
      };
    }
    if (kind === 'automated') {
      for (const [field, value] of [
        ['component', input.component],
        ['package', input.package],
        ['class_name', input.className],
      ] as const) {
        if (value !== undefined) {
          entity[field] = value;
        }
      }
    }
    return entity;
  }
}
