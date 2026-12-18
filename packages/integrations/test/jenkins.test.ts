import { describe, expect, it } from 'vitest';

import { buildStatus, JenkinsClient, jenkinsSettings, jobPath } from '../src/index.js';
import { fakeFetch } from './fakeFetch.js';

const BASE = 'https://jenkins.placeholder.invalid';
const TOKEN = 'synthetic-jenkins-token-0001';
const FIELDS = 'number,result,building,timestamp,duration,url,displayName,artifacts[fileName,relativePath]';
const JOB = '/job/team/job/cova/job/feature%252Flogin';

function client(routes: Parameters<typeof fakeFetch>[0]) {
  const fake = fakeFetch(routes);
  return {
    jenkins: new JenkinsClient(
      { baseUrl: BASE, user: 'jdoe', token: TOKEN },
      { fetchImpl: fake.fetch, env: {} },
    ),
    calls: fake.calls,
  };
}

/** Shape of Jenkins' JSON API (synthetic values). */
const build42 = {
  number: 42,
  result: 'UNSTABLE',
  building: false,
  timestamp: Date.UTC(2026, 11, 1, 6, 0, 0),
  duration: 61_000,
  url: `${BASE}${JOB}/42/`,
  displayName: '#42',
  artifacts: [
    { fileName: 'results.json', relativePath: 'target/cova-report/results.json' },
    { fileName: 'junit.xml', relativePath: 'projects/saucedemo/test-results/junit.xml' },
  ],
};

describe('jenkinsSettings', () => {
  it('reads URL, user and token, the stored token when JENKINS_TOKEN is not set', () => {
    expect(jenkinsSettings({ JENKINS_URL: `${BASE}/`, JENKINS_USER: 'jdoe' }, 'stored')).toEqual({
      baseUrl: BASE,
      user: 'jdoe',
      token: 'stored',
    });
  });

  it('names what is missing', () => {
    expect(() => jenkinsSettings({})).toThrow(/JENKINS_URL is not set/);
    expect(() => jenkinsSettings({ JENKINS_URL: BASE })).toThrow(/JENKINS_USER is not set/);
    expect(() => jenkinsSettings({ JENKINS_URL: BASE, JENKINS_USER: 'jdoe' })).toThrow(/No Jenkins token/);
  });
});

describe('jobPath', () => {
  it('turns folders into /job/ segments and encodes branch names twice', () => {
    expect(jobPath('cova')).toBe('/job/cova');
    expect(jobPath({ job: 'team/cova', branch: 'feature/login' })).toBe(JOB);
    expect(jobPath({ job: 'team / my job' })).toBe('/job/team/job/my%20job');
    expect(() => jobPath(' / ')).toThrow(/job name is missing/);
  });
});

describe('buildStatus', () => {
  it('maps building and results', () => {
    expect(buildStatus({ building: true, result: null })).toBe('running');
    expect(buildStatus({ result: 'SUCCESS' })).toBe('success');
    expect(buildStatus({ result: 'NOT_BUILT' })).toBe('not_built');
    expect(buildStatus({ result: 'WEIRD' })).toBe('unknown');
    expect(buildStatus({})).toBe('unknown');
  });
});

describe('JenkinsClient', () => {
  it('lists the builds of a branch job with basic auth', async () => {
    const tree = encodeURIComponent(`builds[${FIELDS}]{0,5}`);
    const { jenkins, calls } = client({
      [`GET ${BASE}${JOB}/api/json?tree=${tree}`]: {
        body: { builds: [{ number: 43, building: true, result: null, timestamp: 0 }, build42] },
      },
    });
    const builds = await jenkins.builds({ job: 'team/cova', branch: 'feature/login' }, 5);
    expect(builds.map((build) => [build.number, build.status])).toEqual([
      [43, 'running'],
      [42, 'unstable'],
    ]);
    expect(builds[1]).toMatchObject({
      started: '2026-12-01T06:00:00.000Z',
      durationMs: 61_000,
      displayName: '#42',
    });
    expect(calls[0].headers.Authorization).toBe(`Basic ${Buffer.from(`jdoe:${TOKEN}`).toString('base64')}`);
  });

  it('copes with a job without builds', async () => {
    const tree = encodeURIComponent(`builds[${FIELDS}]{0,20}`);
    const { jenkins } = client({ [`GET ${BASE}/job/cova/api/json?tree=${tree}`]: { body: {} } });
    expect(await jenkins.builds('cova')).toEqual([]);
  });

  it('reads a build, finds and downloads its artefacts', async () => {
    const { jenkins, calls } = client({
      [`GET ${BASE}/job/cova/lastBuild/api/json?tree=${encodeURIComponent(FIELDS)}`]: { body: build42 },
      [`GET ${BASE}/job/cova/42/api/json?tree=${encodeURIComponent(FIELDS)}`]: { body: build42 },
      [`GET ${BASE}/job/cova/42/artifact/target/cova-report/results%20all.json`]: { body: '{"ok":true}' },
    });
    expect((await jenkins.build('cova')).status).toBe('unstable');
    expect(await jenkins.findArtifacts('cova', 42, /junit.*\.xml$/)).toEqual([build42.artifacts[1]]);
    const bytes = await jenkins.artifact('cova', 42, 'target/cova-report/results all.json');
    expect(bytes.toString('utf8')).toBe('{"ok":true}');
    expect(calls[2].headers.Accept).toBe('*/*');
  });

  it('fills in what a build answer leaves out', async () => {
    const { jenkins } = client({
      [`GET ${BASE}/job/cova/7/api/json?tree=${encodeURIComponent(FIELDS)}`]: { body: { number: 7 } },
    });
    expect(await jenkins.build('cova', 7)).toEqual({
      number: 7,
      status: 'unknown',
      started: '1970-01-01T00:00:00.000Z',
      durationMs: 0,
      url: '',
      displayName: undefined,
      artifacts: [],
    });
  });

  it('reads the JUnit summary, undefined without a test report', async () => {
    const tree = 'tree=passCount,failCount,skipCount';
    const { jenkins } = client({
      [`GET ${BASE}/job/cova/42/testReport/api/json?${tree}`]: { body: { passCount: 10, failCount: 1 } },
      [`GET ${BASE}/job/cova/lastBuild/testReport/api/json?${tree}`]: { status: 404 },
      [`GET ${BASE}/job/broken/lastBuild/testReport/api/json?${tree}`]: { status: 500 },
    });
    expect(await jenkins.testSummary('cova', 42)).toEqual({ passed: 10, failed: 1, skipped: 0 });
    expect(await jenkins.testSummary('cova')).toBeUndefined();
    await expect(jenkins.testSummary('broken')).rejects.toThrow(/HTTP 500/);
  });

  it('tests the connection and hides the token in errors', async () => {
    const { jenkins } = client({ [`GET ${BASE}/me/api/json?tree=fullName,id`]: { body: { id: 'jdoe' } } });
    expect(await jenkins.currentUser()).toBe('jdoe');
    const rejected = client({
      [`GET ${BASE}/me/api/json?tree=fullName,id`]: { status: 401, body: { message: `token ${TOKEN}` } },
    }).jenkins;
    const error = await rejected.currentUser().catch((caught: unknown) => String(caught));
    expect(error).toMatch(/HTTP 401 – token \*\*\* – check JENKINS_USER/);
    const named = client({
      [`GET ${BASE}/me/api/json?tree=fullName,id`]: { body: { fullName: 'Jane Doe' } },
    }).jenkins;
    expect(await named.currentUser()).toBe('Jane Doe');
    const anonymous = client({ [`GET ${BASE}/me/api/json?tree=fullName,id`]: { body: {} } }).jenkins;
    expect(await anonymous.currentUser()).toBe('?');
  });
});
