import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  baseUrlOf,
  bypassesProxy,
  HttpClient,
  IntegrationError,
  networkSettings,
  redact,
} from '../src/index.js';
import { fakeFetch } from './fakeFetch.js';

const BASE = 'https://tools.placeholder.invalid';

describe('redact', () => {
  it('masks given secrets, authorization values, URL user info, secret parameters and session cookies', () => {
    const text = [
      'token s3cr3t-value in text',
      'Authorization: Bearer abc.DEF-123',
      'Authorization: Basic dXNlcjpwYXNz',
      'proxy http://user:pa55@proxy.placeholder.invalid:8080',
      'https://x.placeholder.invalid/a?api_key=K1&b=2&token=T2#f',
      '{"client_secret": "cs-1", "name": "ok"}',
      'Cookie: LWSSO_COOKIE_KEY=abc123; OCTANE_USER=me',
    ].join('\n');
    const result = redact(text, ['s3cr3t-value', 'abc', undefined]);
    expect(result).not.toMatch(/s3cr3t|DEF-123|dXNlcjpwYXNz|pa55|K1|T2|cs-1|abc123|=me/);
    expect(result).toContain('http://***@proxy.placeholder.invalid:8080');
    expect(result).toContain('?api_key=***&b=2&token=***#f');
    expect(result).toContain('"name": "ok"');
  });

  it('leaves very short secrets alone so ordinary words survive', () => {
    expect(redact('a b c', ['a'])).toBe('a b c');
  });
});

describe('networkSettings', () => {
  it('picks the proxy for the scheme and honours NO_PROXY', () => {
    const env = {
      HTTPS_PROXY: 'http://user:pw@proxy.placeholder.invalid:3128',
      http_proxy: 'http://plain.placeholder.invalid:80',
      NO_PROXY: 'localhost, .intern.placeholder.invalid,other.placeholder.invalid:8443',
    };
    expect(networkSettings('https://jira.placeholder.invalid', env)).toEqual({
      proxy: 'http://***@proxy.placeholder.invalid:3128',
      proxyActive: false,
      caFile: undefined,
      caFileExists: true,
    });
    expect(networkSettings('http://jira.placeholder.invalid', env).proxy).toBe(
      'http://plain.placeholder.invalid:80',
    );
    expect(networkSettings('https://a.intern.placeholder.invalid', env).proxy).toBeUndefined();
    expect(networkSettings('https://other.placeholder.invalid:8443', env).proxy).toBeUndefined();
    expect(networkSettings('https://other.placeholder.invalid', env).proxy).toBeDefined();
  });

  it('knows when Node uses the proxy and whether the CA file exists', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cova-ca-'));
    const ca = path.join(dir, 'ca.pem');
    writeFileSync(ca, 'synthetic');
    expect(networkSettings(BASE, { NODE_USE_ENV_PROXY: '1', NODE_EXTRA_CA_CERTS: ca })).toMatchObject({
      proxyActive: true,
      caFile: ca,
      caFileExists: true,
    });
    expect(
      networkSettings(BASE, { NODE_OPTIONS: '--use-env-proxy', NODE_EXTRA_CA_CERTS: `${ca}.missing` }),
    ).toMatchObject({ proxyActive: true, caFileExists: false });
  });

  it('bypasses everything with *', () => {
    expect(bypassesProxy(new URL(BASE), '*')).toBe(true);
    expect(bypassesProxy(new URL(BASE), undefined)).toBe(false);
  });
});

describe('baseUrlOf', () => {
  it('drops the trailing slash and user info and rejects what is not http(s)', () => {
    expect(baseUrlOf('https://u:p@jira.placeholder.invalid/jira/ ', 'JIRA_URL', 'Jira')).toBe(
      'https://jira.placeholder.invalid/jira',
    );
    expect(() => baseUrlOf('jira', 'JIRA_URL', 'Jira')).toThrow(/JIRA_URL "jira" is not a URL/);
    expect(() => baseUrlOf('ftp://x.placeholder.invalid', 'JIRA_URL', 'Jira')).toThrow(/https:\/\//);
  });
});

describe('HttpClient', () => {
  function client(
    routes: Parameters<typeof fakeFetch>[0],
    extra: Partial<ConstructorParameters<typeof HttpClient>[0]> = {},
  ) {
    const fake = fakeFetch(routes);
    const lines: string[] = [];
    const http = new HttpClient({
      service: 'Tool',
      baseUrl: BASE,
      headers: () => ({ Authorization: 'Bearer tok-SECRET-1' }),
      secrets: ['tok-SECRET-1'],
      fetchImpl: fake.fetch,
      env: {},
      log: (line) => lines.push(line),
      ...extra,
    });
    return { http, calls: fake.calls, lines };
  }

  it('sends JSON and headers, parses JSON and logs without the token', async () => {
    const { http, calls, lines } = client({
      [`POST ${BASE}/api/items?token=tok-SECRET-1`]: { body: { id: 7 } },
    });
    expect(await http.json('POST', '/api/items?token=tok-SECRET-1', { body: { a: 1 } })).toEqual({ id: 7 });
    expect(calls[0].headers).toMatchObject({
      Authorization: 'Bearer tok-SECRET-1',
      Accept: 'application/json',
      'Content-Type': 'application/json',
    });
    expect(calls[0].body).toBe('{"a":1}');
    expect(lines).toEqual([
      expect.stringMatching(
        /^POST https:\/\/tools\.placeholder\.invalid\/api\/items\?token=\*\*\* → 200 \(\d+ ms\)$/,
      ),
    ]);
  });

  it('returns an empty object for an empty answer, bytes for downloads and takes absolute URLs', async () => {
    const { http, calls } = client({
      [`DELETE ${BASE}/x`]: { status: 204 },
      'GET https://other.placeholder.invalid/file.bin': { body: Buffer.from([1, 2, 3]) },
      [`PUT ${BASE}/text`]: { body: 'ok' },
    });
    expect(await http.json('DELETE', '/x')).toEqual({});
    expect([...(await http.bytes('GET', 'https://other.placeholder.invalid/file.bin'))]).toEqual([1, 2, 3]);
    await http.send('PUT', '/text', { body: '<a/>', contentType: 'application/xml' });
    expect(calls[2].headers['Content-Type']).toBe('application/xml');
    expect(calls[2].body).toBe('<a/>');
  });

  it('explains rejected requests with the service message and a hint, never the token', async () => {
    const { http } = client(
      {
        [`GET ${BASE}/401`]: { status: 401, body: { message: 'token tok-SECRET-1 rejected' } },
        [`GET ${BASE}/400`]: {
          status: 400,
          body: { errorMessages: ['bad jql'], errors: { field: 'wrong' } },
        },
        [`GET ${BASE}/octane`]: { status: 400, body: { description_translated: 'Field x unknown' } },
        [`GET ${BASE}/array`]: {
          status: 422,
          body: { errors: [{ title: 'first' }, { description: 'second' }] },
        },
        [`GET ${BASE}/html`]: { status: 404, body: '<html>login</html>' },
        [`GET ${BASE}/407`]: { status: 407 },
      },
      { hints: { 401: 'check the token.' } },
    );
    await expect(http.json('GET', '/401', { what: 'Item 1' })).rejects.toThrow(
      'Item 1: HTTP 401 – token *** rejected – check the token.',
    );
    await expect(http.json('GET', '/400')).rejects.toThrow('Tool: HTTP 400 – bad jql; wrong');
    await expect(http.json('GET', '/octane')).rejects.toThrow('HTTP 400 – Field x unknown');
    await expect(http.json('GET', '/array')).rejects.toThrow('HTTP 422 – first; second');
    await expect(http.json('GET', '/html')).rejects.toThrow(/HTTP 404 – not found/);
    await expect(http.json('GET', '/407')).rejects.toThrow(/proxy wants a login/);
    const error = await http.json('GET', '/401').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(IntegrationError);
    expect(error).toMatchObject({ service: 'Tool', status: 401 });
  });

  it('says when an answer is not JSON', async () => {
    const { http } = client({ [`GET ${BASE}/page`]: { body: '<html>proxy login</html>' } });
    await expect(http.json('GET', '/page')).rejects.toThrow(/not JSON – a proxy or login page/);
  });

  it('explains unreachable hosts: timeout, certificate, inactive proxy, plain network error', async () => {
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    const certificate = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' },
    });
    const refused = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    const routes = {
      [`GET ${BASE}/slow`]: timeout,
      [`GET ${BASE}/cert`]: certificate,
      [`GET ${BASE}/down`]: refused,
    };
    const lines: string[] = [];
    const plain = client(routes, { timeoutMs: 5000, log: (line) => lines.push(line) }).http;
    await expect(plain.json('GET', '/slow')).rejects.toThrow('Tool did not answer within 5 s');
    expect(lines[0]).toMatch(/→ failed/);
    await expect(plain.json('GET', '/cert')).rejects.toThrow(/point NODE_EXTRA_CA_CERTS to the company CA/);
    await expect(plain.json('GET', '/down')).rejects.toThrow(/ECONNREFUSED.*check the URL and the VPN/);

    const proxied = client(routes, {
      env: { HTTPS_PROXY: 'http://u:pw@proxy.placeholder.invalid:3128' },
    }).http;
    await expect(proxied.json('GET', '/down')).rejects.toThrow(
      /proxy is configured \(http:\/\/\*\*\*@proxy\.placeholder\.invalid:3128\), but Node only uses it with NODE_USE_ENV_PROXY=1/,
    );
    const active = client(routes, {
      env: { HTTPS_PROXY: 'http://proxy.placeholder.invalid:3128', NODE_USE_ENV_PROXY: '1' },
    }).http;
    await expect(active.json('GET', '/down')).rejects.toThrow(/check the URL, the VPN and the proxy/);

    const withCa = client(routes, {
      env: { NODE_EXTRA_CA_CERTS: path.join(os.tmpdir(), 'missing-ca.pem') },
    }).http;
    await expect(withCa.json('GET', '/cert')).rejects.toThrow(/missing-ca\.pem, which does not exist/);
    const dir = mkdtempSync(path.join(os.tmpdir(), 'cova-ca-'));
    writeFileSync(path.join(dir, 'ca.pem'), 'synthetic');
    const existingCa = client(routes, { env: { NODE_EXTRA_CA_CERTS: path.join(dir, 'ca.pem') } }).http;
    await expect(existingCa.json('GET', '/cert')).rejects.toThrow(/holds the company CA/);
  });
});
