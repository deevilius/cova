import { IntegrationError } from './errors.js';
import { baseUrlOf, type Fetch, HttpClient, type Log } from './http.js';

export interface JenkinsSettings {
  /** Base URL without trailing slash, e.g. `https://jenkins.example.com`. */
  baseUrl: string;
  /** Jenkins user name the API token belongs to. */
  user: string;
  /** API token (Jenkins → your user → Configure → API Token). */
  token: string;
}

export const JENKINS_VARIABLES = ['JENKINS_URL', 'JENKINS_USER', 'JENKINS_TOKEN'];

/**
 * Jenkins settings from `JENKINS_URL`, `JENKINS_USER` and `JENKINS_TOKEN`; `token` (e.g. from the credential store) is
 * used when `JENKINS_TOKEN` is not set.
 */
export function jenkinsSettings(env: NodeJS.ProcessEnv = process.env, token?: string): JenkinsSettings {
  const url = env.JENKINS_URL?.trim();
  if (!url) {
    throw new IntegrationError('JENKINS_URL is not set (e.g. https://jenkins.example.com).', 'Jenkins');
  }
  const user = env.JENKINS_USER?.trim();
  if (!user) {
    throw new IntegrationError('JENKINS_USER is not set (your Jenkins user name).', 'Jenkins');
  }
  const secret = env.JENKINS_TOKEN?.trim() || token?.trim();
  if (!secret) {
    throw new IntegrationError(
      'No Jenkins token: enter your API token in the COVA settings (or set JENKINS_TOKEN).',
      'Jenkins',
    );
  }
  return { baseUrl: baseUrlOf(url, 'JENKINS_URL', 'Jenkins'), user, token: secret };
}

/** `running` while the build runs, else Jenkins' result in lower case. */
export type BuildStatus =
  'running' | 'success' | 'unstable' | 'failure' | 'aborted' | 'not_built' | 'unknown';

export interface Artifact {
  fileName: string;
  /** Path below the build's artefact root, e.g. `target/cova-report/results.json`. */
  relativePath: string;
}

export interface Build {
  number: number;
  status: BuildStatus;
  /** Start time, ISO 8601. */
  started: string;
  durationMs: number;
  /** Browser URL of the build. */
  url: string;
  displayName?: string;
  artifacts: Artifact[];
}

/** Counts of the JUnit test report of a build. */
export interface TestSummary {
  passed: number;
  failed: number;
  skipped: number;
}

/** A job: its path in folders (`team/cova`) and, for multibranch pipelines, the branch (`feature/login`). */
export interface JobRef {
  job: string;
  branch?: string;
}

/** A build number or a Jenkins permalink. */
export type BuildRef =
  number | 'lastBuild' | 'lastCompletedBuild' | 'lastSuccessfulBuild' | 'lastFailedBuild';

interface RawBuild {
  number: number;
  result?: string | null;
  building?: boolean;
  timestamp?: number;
  duration?: number;
  url?: string;
  displayName?: string;
  artifacts?: Artifact[];
}

const BUILD_FIELDS =
  'number,result,building,timestamp,duration,url,displayName,artifacts[fileName,relativePath]';

/** URL path of a job: folders become `/job/<name>`; a branch name is encoded twice, as Jenkins names branch jobs. */
export function jobPath(ref: JobRef | string): string {
  const { job, branch } = typeof ref === 'string' ? { job: ref, branch: undefined } : ref;
  const segments = job
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => `/job/${encodeURIComponent(segment)}`);
  if (segments.length === 0) {
    throw new IntegrationError('A Jenkins job name is missing (e.g. team/cova).', 'Jenkins');
  }
  if (branch) {
    segments.push(`/job/${encodeURIComponent(encodeURIComponent(branch))}`);
  }
  return segments.join('');
}

function describeJob(ref: JobRef | string): string {
  return typeof ref === 'string' ? ref : ref.branch ? `${ref.job} (${ref.branch})` : ref.job;
}

export function buildStatus(raw: Pick<RawBuild, 'result' | 'building'>): BuildStatus {
  if (raw.building) {
    return 'running';
  }
  const result = raw.result?.toLowerCase();
  return result === 'success' ||
    result === 'unstable' ||
    result === 'failure' ||
    result === 'aborted' ||
    result === 'not_built'
    ? result
    : 'unknown';
}

export interface JenkinsClientOptions {
  fetchImpl?: Fetch;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  log?: Log;
}

/** Jenkins REST (JSON API) with user name and API token: builds, their status and artefacts. */
export class JenkinsClient {
  private readonly http: HttpClient;

  constructor(settings: JenkinsSettings, options: JenkinsClientOptions = {}) {
    const basic = Buffer.from(`${settings.user}:${settings.token}`).toString('base64');
    this.http = new HttpClient({
      service: 'Jenkins',
      baseUrl: settings.baseUrl,
      headers: () => ({ Authorization: `Basic ${basic}` }),
      secrets: [settings.token, basic],
      hints: { 401: 'check JENKINS_USER and your Jenkins API token.' },
      ...options,
    });
  }

  /** Name of the token's user – a connection test. */
  async currentUser(): Promise<string> {
    const user = await this.http.json<{ fullName?: string; id?: string }>(
      'GET',
      '/me/api/json?tree=fullName,id',
    );
    return user.fullName ?? user.id ?? '?';
  }

  /** The latest builds of a job (or of a branch of a multibranch job), newest first. */
  async builds(ref: JobRef | string, limit = 20): Promise<Build[]> {
    const tree = encodeURIComponent(`builds[${BUILD_FIELDS}]{0,${limit}}`);
    const job = await this.http.json<{ builds?: RawBuild[] }>(
      'GET',
      `${jobPath(ref)}/api/json?tree=${tree}`,
      {
        what: `Jenkins job ${describeJob(ref)}`,
      },
    );
    return (job.builds ?? []).map((build) => this.toBuild(build));
  }

  async build(ref: JobRef | string, build: BuildRef = 'lastBuild'): Promise<Build> {
    const raw = await this.http.json<RawBuild>(
      'GET',
      `${jobPath(ref)}/${build}/api/json?tree=${encodeURIComponent(BUILD_FIELDS)}`,
      { what: `Jenkins build ${describeJob(ref)} #${build}` },
    );
    return this.toBuild(raw);
  }

  /** Downloads one artefact of a build, e.g. the `cova report --collect` output or a JUnit XML file. */
  async artifact(ref: JobRef | string, build: BuildRef, relativePath: string): Promise<Buffer> {
    const encoded = relativePath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
    return this.http.bytes('GET', `${jobPath(ref)}/${build}/artifact/${encoded}`, {
      what: `Jenkins artefact ${relativePath} of ${describeJob(ref)} #${build}`,
    });
  }

  /** Artefacts of a build whose relative path matches `pattern`, e.g. `/junit.*\.xml$/`. */
  async findArtifacts(ref: JobRef | string, build: BuildRef, pattern: RegExp): Promise<Artifact[]> {
    return (await this.build(ref, build)).artifacts.filter((artifact) => pattern.test(artifact.relativePath));
  }

  /** Counts of the build's JUnit report; undefined when the build has no test report. */
  async testSummary(ref: JobRef | string, build: BuildRef = 'lastBuild'): Promise<TestSummary | undefined> {
    try {
      const report = await this.http.json<{ passCount?: number; failCount?: number; skipCount?: number }>(
        'GET',
        `${jobPath(ref)}/${build}/testReport/api/json?tree=passCount,failCount,skipCount`,
        { what: `Jenkins test report of ${describeJob(ref)} #${build}` },
      );
      return { passed: report.passCount ?? 0, failed: report.failCount ?? 0, skipped: report.skipCount ?? 0 };
    } catch (error) {
      if (error instanceof IntegrationError && error.status === 404) {
        return undefined;
      }
      throw error;
    }
  }

  private toBuild(raw: RawBuild): Build {
    return {
      number: raw.number,
      status: buildStatus(raw),
      started: new Date(raw.timestamp ?? 0).toISOString(),
      durationMs: raw.duration ?? 0,
      url: raw.url ?? '',
      displayName: raw.displayName,
      artifacts: raw.artifacts ?? [],
    };
  }
}
