import noDefineEnvironment from '../rules/no-define-environment.mjs';
import noHardcodedCredentials from '../rules/no-hardcoded-credentials.mjs';
import noOnly from '../rules/no-only.mjs';
import noPageInSpec from '../rules/no-page-in-spec.mjs';
import noPlaywrightTestImport from '../rules/no-playwright-test-import.mjs';
import noWaitForTimeout from '../rules/no-wait-for-timeout.mjs';
import noXPath from '../rules/no-xpath.mjs';
import requireTestTag from '../rules/require-test-tag.mjs';
import testCaseExists from '../rules/test-case-exists.mjs';
import plugin from '../index.mjs';
import { ruleTester, SCREENPLAY, SPEC } from './rule-tester.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('plugin', () => {
  it('exports all rules in the recommended config', () => {
    expect(Object.keys(plugin.configs.recommended.rules)).toEqual(
      Object.keys(plugin.rules).map((name) => `cova/${name}`),
    );
  });
});

ruleTester.run('no-playwright-test-import', noPlaywrightTestImport, {
  valid: [
    { code: "import { describe, it } from '@comdirect-qa/cova-core';", filename: SPEC },
    {
      code: "import { defineConfig } from '@playwright/test';",
      filename: 'projects/demo/playwright.config.ts',
    },
    {
      code: "import { defineConfig } from '@playwright/test';",
      filename: 'C:\\dev\\cova\\projects\\x\\playwright.config.ts',
    },
    { code: "import { chromium } from 'playwright';", filename: SPEC },
  ],
  invalid: [
    {
      code: "import { test, expect } from '@playwright/test';",
      filename: SPEC,
      errors: [{ messageId: 'noImport' }],
    },
    {
      code: "import type { Page } from '@playwright/test';",
      filename: SCREENPLAY,
      errors: [{ messageId: 'noImport' }],
    },
    {
      code: "export { expect } from '@playwright/test';",
      filename: SCREENPLAY,
      errors: [{ messageId: 'noImport' }],
    },
    {
      code: "const { test } = require('@playwright/test');",
      filename: SPEC,
      errors: [{ messageId: 'noImport' }],
    },
    { code: "await import('@playwright/test');", filename: SPEC, errors: [{ messageId: 'noImport' }] },
    {
      code: "import x from '@playwright/test/reporter';",
      filename: SPEC,
      errors: [{ messageId: 'noImport' }],
    },
  ],
});

ruleTester.run('no-wait-for-timeout', noWaitForTimeout, {
  valid: [
    'await actor.attemptsTo(Wait.until(LoginPage.submit(), isVisible()));',
    'const waitForTimeoutMs = 3;',
    "await page.waitForLoadState('domcontentloaded');",
  ],
  invalid: [
    { code: 'await page.waitForTimeout(1000);', errors: [{ messageId: 'noWait' }] },
    { code: "await page.waitForLoadState('networkidle');", errors: [{ messageId: 'noNetworkIdle' }] },
    { code: "await page.goto('/', { waitUntil: 'networkidle' });", errors: [{ messageId: 'noNetworkIdle' }] },
    {
      code: "import { WaitForNetworkIdle } from '@comdirect-qa/cova-core'; WaitForNetworkIdle.now();",
      errors: [{ messageId: 'noNetworkIdle' }],
    },
    { code: "await frame['waitForTimeout'](500);", errors: [{ messageId: 'noWait' }] },
    { code: 'await waitForTimeout(500);', errors: [{ messageId: 'noWait' }] },
  ],
});

ruleTester.run('no-xpath', noXPath, {
  valid: [
    'By.css(\'[data-testid="login"]\')',
    "By.role('button', { name: 'Log in' })",
    "const url = 'https://www.comdirect.de/';",
    "const cdn = '//cdn.example.com/lib.js';",
    "const comment = 'a // b';",
    "import x from './foo';",
  ],
  invalid: [
    { code: "By.xpath('//button')", errors: [{ messageId: 'noXPath' }, { messageId: 'noXPath' }] },
    { code: 'By.xpath(selector)', errors: [{ messageId: 'noXPath' }] },
    { code: 'page.locator(\'xpath=//div[@id="x"]\')', errors: [{ messageId: 'noXPath' }] },
    { code: 'By.css(\'//div[@class="login"]\')', errors: [{ messageId: 'noXPath' }] },
    { code: "const s = '(//li)[2]';", errors: [{ messageId: 'noXPath' }] },
    { code: 'const s = `//td[text()="${name}"]`;', errors: [{ messageId: 'noXPath' }] },
  ],
});

ruleTester.run('no-page-in-spec', noPageInSpec, {
  valid: [
    { code: "it('x', { tag: ['@smoke'] }, async ({ actor }) => {});", filename: SPEC },
    { code: 'Ensure.that(Page.current().url().href, startsWith(Environment.url()));', filename: SPEC },
    { code: "const go = async ({ page }) => page.goto('/');", filename: SCREENPLAY },
    {
      code: "const go = ({ page }) => page.goto('/');",
      filename: 'projects/x/src/screenplay/spec/helper.ts',
    },
    { code: 'const { pageSize } = options; paging.page;', filename: SPEC },
  ],
  invalid: [
    {
      code: "it('x', { tag: ['@smoke'] }, async ({ actor, page }) => { await page.goto('/'); });",
      filename: SPEC,
      errors: [{ messageId: 'noPage' }, { messageId: 'noPage' }],
    },
    { code: 'const { page } = fixtures;', filename: SPEC, errors: [{ messageId: 'noPage' }] },
    {
      code: "it('x', {}, async ({ page: p }) => {});",
      filename: 'C:\\dev\\cova\\projects\\x\\spec\\web\\a.spec.ts',
      errors: [{ messageId: 'noPage' }],
    },
  ],
});

ruleTester.run('require-test-tag', requireTestTag, {
  valid: [
    { code: "it('a', { tag: ['@smoke'] }, async () => {});", filename: SPEC },
    { code: "it('a', { tag: '@regression' }, async () => {});", filename: SPEC },
    { code: "it('a', { tag: ['@custom', '@prod-safe'] }, async () => {});", filename: SPEC },
    { code: "it('a', { tag: [Tags.smoke, Tags.prodSafe] }, async () => {});", filename: SPEC },
    { code: "it.fixme('a', { tag: [Tags.regression, Tags.destructive] }, async () => {});", filename: SPEC },
    { code: "it('a', { tag: [Tags.regression, Tags.next] }, async () => {});", filename: SPEC },
    { code: "it(`a ${x}`, { tag: ['@smoke'] }, async () => {});", filename: SPEC },
    { code: "it.fixme(); it.skip(browserName === 'webkit', 'kaputt');", filename: SPEC },
    { code: "it('a', async () => {});", filename: SCREENPLAY },
    {
      code: "it('a', { tag: ['@team'] }, async () => {});",
      filename: SPEC,
      options: [{ knownTags: ['@team'] }],
    },
  ],
  invalid: [
    { code: "it('a', async () => {});", filename: SPEC, errors: [{ messageId: 'missingOptions' }] },
    { code: "it.fixme('a', async () => {});", filename: SPEC, errors: [{ messageId: 'missingOptions' }] },
    {
      code: "it('a', { timeout: 5000 }, async () => {});",
      filename: SPEC,
      errors: [{ messageId: 'missingTag' }],
    },
    {
      code: "it('a', { tag: [Tags.next] }, async () => {});",
      filename: SPEC,
      errors: [{ messageId: 'noKnownTag' }],
    },
    {
      code: "it('a', { tag: ['@outgoing'] }, async () => {});",
      filename: SPEC,
      errors: [{ messageId: 'noKnownTag' }],
    },
    { code: "it('a', { tag: [] }, async () => {});", filename: SPEC, errors: [{ messageId: 'noKnownTag' }] },
    {
      code: "it('a', { tag: ['@smok'] }, async () => {});",
      filename: SPEC,
      errors: [{ messageId: 'noKnownTag' }],
    },
    {
      code: "it('a', { tag: myTags }, async () => {});",
      filename: SPEC,
      errors: [{ messageId: 'noKnownTag' }],
    },
  ],
});

ruleTester.run('no-hardcoded-credentials', noHardcodedCredentials, {
  valid: [
    "const c = { password: secret('PROD_ADMIN_PASSWORD') };",
    "const c = { password: plaintext('password123', { reason: 'public demo credentials' }) };",
    "const c = { username: 'admin', password: Environment.password('admin') };",
    'const c = { password: LoginPage.password() };',
    "const c = { password: '' };",
    'const c = { token: `Bearer ${token}` };',
    "notes().set('authToken', value);",
    'type T = { token: string };',
    "const c = { secret: secret('API_SECRET') };",
  ],
  invalid: [
    {
      code: "const c = { password: 'geheim' };",
      errors: [{ messageId: 'hardcoded', data: { name: 'password', envName: 'PASSWORD' } }],
    },
    {
      code: "const c = { apiKey: 'abc' };",
      errors: [{ messageId: 'hardcoded', data: { name: 'apiKey', envName: 'API_KEY' } }],
    },
    { code: "const c = { 'client_secret': 'abc' };", errors: [{ messageId: 'hardcoded' }] },
    { code: 'const c = { token: `abc` };', errors: [{ messageId: 'hardcoded' }] },
    { code: "const password = 'geheim';", errors: [{ messageId: 'hardcoded' }] },
    { code: "options.secret = 'abc';", errors: [{ messageId: 'hardcoded' }] },
    { code: "class Login { password = 'geheim'; }", errors: [{ messageId: 'hardcoded' }] },
  ],
});

ruleTester.run('no-only', noOnly, {
  valid: ["it('a', async () => {});", "describe('a', () => {});", 'const only = list.only;'],
  invalid: [
    { code: "it.only('a', async () => {});", errors: [{ messageId: 'noOnly', data: { call: 'it.only' } }] },
    { code: "describe.only('a', () => {});", errors: [{ messageId: 'noOnly' }] },
    { code: "describe.serial.only('a', () => {});", errors: [{ messageId: 'noOnly' }] },
    { code: "test.only('a', async () => {});", errors: [{ messageId: 'noOnly' }] },
  ],
});

const COMDIRECT_ENV = 'projects/comdirect-web/environments/production.ts';
const PROTRADER_ENV = 'projects/protrader/environments/live.ts';

ruleTester.run('no-define-environment', noDefineEnvironment, {
  valid: [
    {
      code: "import { comdirectEnvironment } from '@comdirect-qa/cova-comdirect';",
      filename: COMDIRECT_ENV,
    },
    { code: "import { secret } from '@comdirect-qa/cova-core';", filename: COMDIRECT_ENV },
    // projects without @comdirect-qa/cova-comdirect keep using defineEnvironment
    {
      code: "import { defineEnvironment } from '@comdirect-qa/cova-core';",
      filename: 'projects/demo/environments/prod.ts',
    },
    {
      code: "import { defineEnvironment } from '@comdirect-qa/cova-core';",
      filename: 'projects/demo/environments/test.ts',
    },
  ],
  invalid: [
    {
      code: "import { defineEnvironment, secret } from '@comdirect-qa/cova-core';",
      filename: COMDIRECT_ENV,
      errors: [{ messageId: 'noDefineEnvironment' }],
    },
    {
      code: "import { defineEnvironment as env } from '@comdirect-qa/cova-core';",
      filename: PROTRADER_ENV,
      errors: [{ messageId: 'noDefineEnvironment' }],
    },
    {
      code: "import * as core from '@comdirect-qa/cova-core'; export default core.defineEnvironment({});",
      filename: 'projects\\comdirect-api\\environments\\x.ts',
      errors: [{ messageId: 'noDefineEnvironment' }],
    },
  ],
});

// a project with a test library in a temporary folder: the rule reads qa/library/ of the spec's project
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-rules-'));
const libraryCase = (id, status) =>
  `---\ntype: test-case\nid: ${id} # stable\ntitle: x\nstatus: ${status}\n---\n# x\n`;
fs.writeFileSync(path.join(project, 'package.json'), '{}');
fs.mkdirSync(path.join(project, 'qa/library/shop/cart'), { recursive: true });
fs.writeFileSync(path.join(project, 'qa/library/capabilities.yml'), 'capabilities: {}');
fs.writeFileSync(
  path.join(project, 'qa/library/shop/cart/SHOP-TC-0001.md'),
  libraryCase('SHOP-TC-0001', 'reviewed'),
);
fs.writeFileSync(
  path.join(project, 'qa/library/shop/cart/SHOP-TC-0002.md'),
  libraryCase("'SHOP-TC-0002'", 'obsolete'),
);
fs.writeFileSync(path.join(project, 'qa/library/shop/cart/notes.txt'), 'id: SHOP-TC-0003');
const librarySpec = path.join(project, 'spec', 'web', 'cart.spec.ts');
const libraryScreenplay = path.join(project, 'src', 'screenplay', 'cart', 'tasks.ts');

ruleTester.run('test-case-exists', testCaseExists, {
  valid: [
    {
      code: "it('adds', { tag: ['@smoke'], annotation: [testCase('SHOP-TC-0001')] }, async () => {});",
      filename: librarySpec,
    },
    {
      code: "it('adds', { annotation: testCase(`SHOP-TC-0001`) }, async () => {});",
      filename: librarySpec,
    },
    { code: "testCase('SHOP-TC-0404');", filename: libraryScreenplay },
    { code: "other.testCase(id); somethingElse('SHOP-TC-0404');", filename: librarySpec },
  ],
  invalid: [
    { code: "testCase('SHOP-TC-0404');", filename: librarySpec, errors: [{ messageId: 'unknownId' }] },
    { code: "testCase('SHOP-TC-0003');", filename: librarySpec, errors: [{ messageId: 'unknownId' }] },
    { code: "testCase('SHOP-TC-0002');", filename: librarySpec, errors: [{ messageId: 'obsoleteId' }] },
    { code: "testCase('shop-1');", filename: librarySpec, errors: [{ messageId: 'badId' }] },
    { code: 'testCase(id);', filename: librarySpec, errors: [{ messageId: 'dynamicId' }] },
    { code: 'testCase();', filename: librarySpec, errors: [{ messageId: 'dynamicId' }] },
  ],
});

// without qa/library/ every id is unknown
const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-rules-empty-'));
fs.writeFileSync(path.join(empty, 'package.json'), '{}');
ruleTester.run('test-case-exists (no library)', testCaseExists, {
  valid: [],
  invalid: [
    {
      code: "testCase('SHOP-TC-0001');",
      filename: path.join(empty, 'spec', 'web', 'cart.spec.ts'),
      errors: [{ messageId: 'unknownId' }],
    },
  ],
});
