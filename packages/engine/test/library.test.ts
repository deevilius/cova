import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolveRules } from '@comdirect-qa/cova-core/rules';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseSimpleYaml } from '../src/commands/frontMatter.js';
import {
  capabilitiesForTicket,
  defaultPrefix,
  nextTestCaseId,
  parseCapabilities,
  parseCatalog,
  parseSpecLink,
  parseTestCase,
  parseTestCaseBody,
  renderLibrarySection,
  renderTestCase,
  scanLibrary,
  type TestCase,
  testCaseHash,
  testCaseIdsInSource,
} from '../src/commands/library.js';
import { checkQa, renderIndex, scanQa, writeIndex } from '../src/commands/qa.js';

const CAPABILITIES = `# capabilities of the shop
prefix: SHOP
domains:
  shop:
    title: Shop
    capabilities:
      cart:
        title: Cart
        scope: add, remove
        jira:
          components: [Cart, Basket]
          labels:
            - cart
        confluence: ['12345']
      checkout:
        title: Checkout
        jira:
          components: [Checkout]
`;

const BODY = `
# A customer can add a product to the cart

## Preconditions

- logged in as customer

## Steps

1. Add the backpack to the cart
2. Open the cart

## Expected results

- the cart shows the backpack
  with its price
`;

const caseFile = (fields: Record<string, string> = {}, body = BODY) => {
  const data: Record<string, string> = {
    type: 'test-case',
    id: 'SHOP-TC-0001',
    title: 'A customer can add a product to the cart',
    capability: 'cart',
    kind: 'automated',
    priority: 'high',
    regression: 'true',
    specs: "['spec/web/cart.spec.ts#lets a customer add a product']",
    status: 'reviewed',
    ...fields,
  };
  const lines = Object.entries(data)
    .filter(([, value]) => value !== '')
    .map(([key, value]) => `${key}: ${value}`);
  return `---\n${lines.join('\n')}\n---\n${body}`;
};

const SPEC = `import { describe, it, testCase } from '@comdirect-qa/cova-core';
describe('Cart', () => {
  it('lets a customer add a product', { tag: ['@smoke'], annotation: [testCase('SHOP-TC-0001')] }, async () => {});
});
`;

describe('parseSimpleYaml', () => {
  it('reads nested maps, inline and block lists, quotes and comments', () => {
    const { data, errors } = parseSimpleYaml(CAPABILITIES);
    expect(errors).toEqual([]);
    expect(data).toEqual({
      prefix: 'SHOP',
      domains: {
        shop: {
          title: 'Shop',
          capabilities: {
            cart: {
              title: 'Cart',
              scope: 'add, remove',
              jira: { components: ['Cart', 'Basket'], labels: ['cart'] },
              confluence: ['12345'],
            },
            checkout: { title: 'Checkout', jira: { components: ['Checkout'] } },
          },
        },
      },
    });
  });

  it('accepts a list at the indent of its key and an empty map', () => {
    expect(parseSimpleYaml('a:\n- x\n- "y # z"\nb: {}\n').data).toEqual({ a: ['x', 'y # z'], b: {} });
  });

  it('reports what it cannot read, with the line', () => {
    expect(parseSimpleYaml('- x\n').errors).toEqual([
      'line 1: a list item needs a key above it (key:\\n  - value)',
    ]);
    expect(parseSimpleYaml('a: 1\na: 2\n').errors).toEqual(['line 2: "a" appears twice']);
    expect(parseSimpleYaml('just text\n').errors).toEqual(['line 1: expected "key: value"']);
    expect(parseSimpleYaml('\ta: 1\n').errors).toEqual(['line 1: indent with spaces, not tabs']);
    expect(parseSimpleYaml('a:\n  - name: x\n').errors[0]).toContain('lists of maps are not supported');
    expect(parseSimpleYaml('a:\n  - x\n  b: y\n').errors[0]).toContain('follows a list');
    expect(parseSimpleYaml('a:\n  b: 1\n  - x\n').errors[0]).toContain('needs a key above it');
  });
});

describe('ids', () => {
  it('derives a default prefix from the project name', () => {
    expect(defaultPrefix('saucedemo')).toBe('SAUCEDEM');
    expect(defaultPrefix('restful-booker')).toBe('RESTFULB');
    expect(defaultPrefix('42-app')).toBe('APP');
    expect(defaultPrefix('---')).toBe('TC');
  });

  it('takes the number after the highest id of the prefix and never reuses one', () => {
    expect(nextTestCaseId('SHOP', [])).toBe('SHOP-TC-0001');
    expect(nextTestCaseId('SHOP', ['SHOP-TC-0002', 'SHOP-TC-0010', 'OTHER-TC-0099', 'junk'])).toBe(
      'SHOP-TC-0011',
    );
    expect(nextTestCaseId('SHOP', ['SHOP-TC-9999'])).toBe('SHOP-TC-10000');
    expect(() => nextTestCaseId('shop', [])).toThrow(/upper-case/);
  });
});

describe('parseCapabilities', () => {
  it('reads the prefix and the Jira and Confluence mapping of each capability', () => {
    const { capabilities, errors } = parseCapabilities(CAPABILITIES);
    expect(errors).toEqual([]);
    expect(capabilities).toEqual({
      prefix: 'SHOP',
      domains: [{ name: 'shop', title: 'Shop' }],
      capabilities: [
        {
          name: 'cart',
          domain: 'shop',
          title: 'Cart',
          scope: 'add, remove',
          jira: { components: ['Cart', 'Basket'], labels: ['cart'] },
          confluence: ['12345'],
        },
        {
          name: 'checkout',
          domain: 'shop',
          title: 'Checkout',
          jira: { components: ['Checkout'], labels: [] },
          confluence: [],
        },
      ],
    });
  });

  it('names wrong keys and values', () => {
    const { errors } = parseCapabilities(
      'prefix: shop\nother: 1\ndomains:\n  shop:\n    owner: me\n    capabilities:\n      Cart_Page:\n        owner: me\n' +
        '        jira:\n          team: x\n          components:\n            sub: 1\n        confluence: [abc]\n      plain: text\n',
    );
    expect(errors).toEqual([
      'unknown key "other" – only prefix, catalog, capabilities and domains',
      'prefix must be upper-case letters and digits, e.g. SAUCE',
      'domain "shop": unknown key "owner" – only title, capabilities',
      'capability "Cart_Page" must be kebab-case, like the folder src/screenplay/shop/<capability>',
      'capability "Cart_Page": unknown key "owner" – only title, scope, jira, confluence',
      'capability "Cart_Page": unknown jira key "team" – only components, labels',
      'capability "Cart_Page": jira components and labels must be lists',
      'capability "Cart_Page": confluence must be a list of page ids (digits)',
      'capability "plain" must be a map (title, scope, jira, confluence)',
    ]);
    expect(parseCapabilities('prefix: SHOP\n').errors).toEqual([
      'domains: a map of domain name → { title, capabilities } is missing',
    ]);
    expect(parseCapabilities('capabilities:\n  cart:\n    title: Cart\n').errors).toContain(
      'capabilities belong below a domain (domains: <domain>: capabilities:), or need a catalog',
    );
    expect(
      parseCapabilities('domains:\n  shop:\n    capabilities:\n      cart:\n        jira: [x]\n').errors,
    ).toEqual(['capability "cart": jira must be a map with components and labels']);
  });

  it('uses the name of a capability once across the domains', () => {
    const { catalog, errors } = parseCatalog(
      'domains:\n  a:\n    capabilities:\n      cart:\n        title: A\n  b:\n    capabilities:\n      cart:\n        title: B\n  C:\n    title: C\n',
    );
    expect(catalog.capabilities.map(({ domain, title }) => [domain, title])).toEqual([['a', 'A']]);
    expect(errors).toEqual([
      'capability "cart" is in the domains a and b – a name is used once',
      'domain "C" must be kebab-case, like the folder spec/<kind>/<domain>',
      'domain "C": capabilities, a map of capability name → { title, … }, is missing',
    ]);
  });

  it('takes the domains from a catalog or defines its own, not both', () => {
    expect(parseCapabilities('catalog: requirements/domains.yml\ncapabilities: [cart]\n')).toEqual({
      capabilities: {
        catalog: 'requirements/domains.yml',
        selection: ['cart'],
        domains: [],
        capabilities: [],
      },
      errors: [],
    });
    expect(parseCapabilities('catalog: x.yml\ndomains: {}\ncapabilities: cart\n').errors).toEqual([
      'domains come from the catalog – remove them here or remove "catalog"',
      'capabilities must be a list of names of the catalog (without it: all of them)',
    ]);
  });

  it('finds the capabilities of a Jira ticket by component or label, ignoring case', () => {
    const { capabilities } = parseCapabilities(CAPABILITIES).capabilities;
    expect(capabilitiesForTicket(capabilities, { components: ['basket'] })).toEqual(['cart']);
    expect(capabilitiesForTicket(capabilities, { labels: ['CART'], components: ['Checkout'] })).toEqual([
      'cart',
      'checkout',
    ]);
    expect(capabilitiesForTicket(capabilities, {})).toEqual([]);
  });
});

describe('test case files', () => {
  it('reads spec links with and without a test title', () => {
    expect(parseSpecLink('spec/web/cart.spec.ts#lets a customer #1')).toEqual({
      file: 'spec/web/cart.spec.ts',
      test: 'lets a customer #1',
    });
    expect(parseSpecLink('spec/web/cart.spec.ts')).toEqual({ file: 'spec/web/cart.spec.ts' });
    expect(parseSpecLink('spec/web/cart.spec.ts#')).toEqual({ file: 'spec/web/cart.spec.ts' });
  });

  it('reads the body sections, continuation lines and fenced Gherkin', () => {
    expect(
      parseTestCaseBody(`${BODY}\n## Gherkin\n\n\`\`\`gherkin\nGiven a customer\nWhen …\n\`\`\`\n`),
    ).toEqual({
      preconditions: ['logged in as customer'],
      steps: ['Add the backpack to the cart', 'Open the cart'],
      expectedResults: ['the cart shows the backpack with its price'],
      gherkin: 'Given a customer\nWhen …',
    });
    expect(parseTestCaseBody('## Notes\n\nfree text\n## Steps\nopen it\n')).toEqual({
      preconditions: [],
      steps: ['open it'],
      expectedResults: [],
    });
  });

  it('parses a valid case', () => {
    const { testCase, problems } = parseTestCase(caseFile({ octane: '4711', jira: '[SHOP-12]' }));
    expect(problems).toEqual([
      {
        level: 'warning',
        rule: 'library/published-hash',
        message: expect.stringContaining('without octaneHash'),
      },
    ]);
    expect(testCase).toMatchObject({
      id: 'SHOP-TC-0001',
      capability: 'cart',
      kind: 'automated',
      regression: true,
      octane: '4711',
      jira: ['SHOP-12'],
      tags: [],
      specs: [{ file: 'spec/web/cart.spec.ts', test: 'lets a customer add a product' }],
      steps: ['Add the backpack to the cart', 'Open the cart'],
    });
  });

  it('reports every wrong field', () => {
    const { testCase, problems } = parseTestCase(
      caseFile({
        type: 'test-plan',
        id: 'shop-1',
        title: '',
        capability: 'Cart',
        kind: 'robot',
        priority: 'urgent',
        regression: 'yes',
        status: 'done',
        octane: 'abc',
        octaneHash: 'xyz',
        specs: '[cart.ts]',
        owner: 'me',
      }),
    );
    expect(testCase).toBeUndefined();
    expect(problems.map((problem) => problem.message)).toEqual([
      'front matter: unknown field "owner"',
      'front matter: type must be "test-case"',
      'front matter: id must look like SAUCE-TC-0001 (<PREFIX>-TC-<number>)',
      'front matter: title is missing',
      'front matter: capability must be kebab-case, as in src/screenplay/<domain>/<capability>',
      'front matter: kind must be one of manual, automated, both',
      'front matter: priority must be one of low, medium, high, critical',
      'front matter: regression must be true or false',
      'front matter: status must be one of draft, reviewed, published, obsolete',
      'front matter: octane must be the numeric id of the Octane test',
      'front matter: octaneHash must be the 16-character content hash written by the publish to Octane',
      'front matter: spec cart.ts must be spec/<kind>/<domain>/<capability>/<name>.spec.ts[#<test title>]',
    ]);
    expect(parseTestCase('# no front matter').problems).toEqual([
      { level: 'error', message: 'has no front matter (--- type: test-case … ---)' },
    ]);
  });

  it('needs specs for reviewed automated cases and steps for reviewed manual ones', () => {
    expect(parseTestCase(caseFile({ specs: '[]' })).problems[0]!.message).toBe(
      'kind automated and status reviewed need the automated test in specs: [spec/…#<test title>]',
    );
    expect(parseTestCase(caseFile({ specs: '[]', status: 'draft' })).problems).toEqual([]);
    expect(parseTestCase(caseFile({ kind: 'both' }, '\n## Steps\n\n- x\n')).problems).toEqual([
      {
        level: 'error',
        message: 'kind both and status reviewed need ## Expected results',
        rule: 'case/manual-needs-expected-results',
      },
    ]);
    expect(
      parseTestCase(caseFile({ kind: 'manual', specs: '[]' }, '')).problems.map((p) => p.message),
    ).toEqual([
      'kind manual and status reviewed need ## Steps',
      'kind manual and status reviewed need ## Expected results',
    ]);
    expect(parseTestCase(caseFile({ kind: 'manual' })).problems).toEqual([
      {
        level: 'warning',
        rule: 'case/manual-without-spec',
        message: 'kind manual but specs are linked – set kind: both or remove the specs',
      },
    ]);
  });

  it('warns about a published case without Octane id and about drift from Octane', () => {
    expect(parseTestCase(caseFile({ status: 'published' })).problems).toEqual([
      {
        level: 'warning',
        rule: 'case/published-has-octane-id',
        message: 'status published but no octane id – publish it to Octane from COVA Studio',
      },
    ]);
    const { testCase } = parseTestCase(caseFile());
    const hash = testCaseHash(testCase!);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(parseTestCase(caseFile({ status: 'published', octane: '1', octaneHash: hash })).problems).toEqual(
      [],
    );
    const changed = parseTestCase(
      caseFile(
        { status: 'published', octane: '1', octaneHash: hash },
        BODY.replace('Open the cart', 'Open it'),
      ),
    );
    expect(changed.testCase).toBeDefined();
    expect(changed.problems).toEqual([
      {
        level: 'warning',
        rule: 'library/changed-since-publish',
        message: expect.stringMatching(/^changed since the last publish to Octane \(hash \w+, Octane \w+\)/),
      },
    ]);
  });

  it('hashes content, not whitespace or front matter like status', () => {
    const { testCase } = parseTestCase(caseFile());
    expect(testCaseHash({ ...testCase!, steps: ['Add  the backpack to the cart ', 'Open the cart'] })).toBe(
      testCaseHash(testCase!),
    );
    expect(testCaseHash({ ...testCase!, priority: 'low' })).not.toBe(testCaseHash(testCase!));
  });

  it('writes a case that reads back the same', () => {
    const testCase: TestCase = {
      id: 'SHOP-TC-0007',
      title: "A customer's order: confirmed",
      capability: 'checkout',
      kind: 'both',
      priority: 'critical',
      regression: false,
      status: 'published',
      octane: '4711',
      octaneHash: '0123456789abcdef',
      specs: [{ file: 'spec/web/checkout.spec.ts', test: 'lets a customer order a product' }],
      tags: ['@smoke'],
      jira: ['SHOP-1'],
      preconditions: [],
      steps: ['Order the backpack', 'Read the confirmation'],
      expectedResults: ['Thank you for your order!'],
      gherkin: 'Given a customer\nThen thanks',
    };
    const text = renderTestCase(testCase);
    expect(text).toContain('title: "A customer\'s order: confirmed"');
    expect(text).toContain("  - 'spec/web/checkout.spec.ts#lets a customer order a product'");
    expect(parseTestCase(text).testCase).toEqual(testCase);
    const minimal = renderTestCase({
      ...testCase,
      specs: [],
      tags: [],
      jira: [],
      octane: undefined,
      octaneHash: undefined,
      gherkin: undefined,
      title: 'true',
    });
    expect(minimal).toContain("title: 'true'");
    expect(minimal).toContain('specs: []');
    expect(minimal).not.toContain('octane');
  });

  it('finds testCase() calls in a spec source', () => {
    expect(
      testCaseIdsInSource(`${SPEC}\ntestCase("SHOP-TC-0002"); testCase( \`SHOP-TC-0003\` ); testCase(id)`),
    ).toEqual(['SHOP-TC-0001', 'SHOP-TC-0002', 'SHOP-TC-0003']);
  });
});

describe('scanLibrary', () => {
  let root: string;
  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  const messages = () => scanLibrary(root, 'shop').problems.map((p) => `${p.level} ${p.file}: ${p.message}`);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-library-'));
    write('qa/library/capabilities.yml', CAPABILITIES);
    write('qa/library/shop/cart/SHOP-TC-0001.md', caseFile());
    write('spec/web/cart.spec.ts', SPEC);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('reads a tidy library without problems', () => {
    const scan = scanLibrary(root, 'shop');
    expect(scan.problems).toEqual([]);
    expect(scan.prefix).toBe('SHOP');
    expect(scan.capabilities.map((capability) => capability.name)).toEqual(['cart', 'checkout']);
    expect(scan.cases).toHaveLength(1);
    expect(scan.cases[0]).toMatchObject({
      file: 'qa/library/shop/cart/SHOP-TC-0001.md',
      hash: expect.any(String),
    });
  });

  it('is empty and quiet for a project without library', () => {
    fs.rmSync(path.join(root, 'qa'), { recursive: true });
    expect(scanLibrary(root, 'saucedemo')).toEqual({
      exists: false,
      prefix: 'SAUCEDEM',
      domains: [],
      capabilities: [],
      cases: [],
      definition: resolveRules().testCase,
      problems: [],
    });
  });

  it('checks files, folders, ids and capabilities across the library', () => {
    const draft = { specs: '[]', status: 'draft' };
    write('qa/library/notes.txt', 'x');
    write(
      'qa/library/shop/payment/SHOP-TC-0002.md',
      caseFile({ ...draft, id: 'SHOP-TC-0002', capability: 'cart' }),
    );
    write('qa/library/shop/cart/SHOP-TC-0003.md', caseFile({ ...draft, id: 'SHOP-TC-0001' }));
    write('qa/library/shop/cart/case.md', 'x');
    write('qa/library/shop/cart/SHOP-TC-0004.md', 'no front matter');
    write('qa/library/shop/cart/OTHER-TC-0005.md', caseFile({ ...draft, id: 'OTHER-TC-0005' }));
    expect(messages()).toEqual([
      'error qa/library/notes.txt: does not belong here – qa/library/ holds capabilities.yml and the folders <domain>/<capability>/',
      'error qa/library/shop/cart/OTHER-TC-0005.md: id must start with SHOP-TC- (prefix of this project, capabilities.yml)',
      'error qa/library/shop/cart/SHOP-TC-0003.md: front matter: id must be SHOP-TC-0003, as in the file name',
      'error qa/library/shop/cart/SHOP-TC-0003.md: id SHOP-TC-0001 is used by qa/library/shop/cart/SHOP-TC-0001.md too',
      'error qa/library/shop/cart/SHOP-TC-0004.md: has no front matter (--- type: test-case … ---)',
      'error qa/library/shop/cart/case.md: must be <PREFIX>-TC-<nnnn>.md, one test case per file',
      'error qa/library/shop/payment/: capability "payment" is not in capabilities.yml or its catalog',
      'error qa/library/shop/payment/SHOP-TC-0002.md: front matter: capability must be "payment", the folder of the file',
    ]);
  });

  it('needs capabilities.yml and reports what is wrong in it', () => {
    write('qa/library/capabilities.yml', 'prefix: shop\ndomains: {}\n');
    expect(messages()).toEqual([
      'error qa/library/capabilities.yml: prefix must be upper-case letters and digits, e.g. SAUCE',
      'error qa/library/shop/cart/: domain "shop" is not in capabilities.yml or its catalog',
    ]);
    fs.rmSync(path.join(root, 'qa/library/capabilities.yml'));
    expect(messages()).toEqual([
      'error qa/library/capabilities.yml: is missing – it holds the id prefix and the domains of the project',
    ]);
  });

  it('selects its capabilities from the shared catalog of the repository', () => {
    write('requirements/domains.yml', CAPABILITIES.replace('prefix: SHOP\n', ''));
    write('projects/a/qa/library/capabilities.yml', 'catalog: requirements/domains.yml\n');
    write(
      'projects/b/qa/library/capabilities.yml',
      'catalog: requirements/domains.yml\ncapabilities: [checkout, cards]\n',
    );
    write('projects/c/qa/library/capabilities.yml', 'catalog: requirements/gone.yml\n');
    const scan = (name: string) => scanLibrary(path.join(root, 'projects', name), name);
    expect(scan('a').capabilities.map(({ name }) => name)).toEqual(['cart', 'checkout']);
    expect(scan('a').problems).toEqual([]);
    expect(scan('b').capabilities.map(({ name }) => name)).toEqual(['checkout']);
    expect(scan('b').domains).toEqual([{ name: 'shop', title: 'Shop' }]);
    expect(scan('b').problems[0]?.message).toBe('capability "cards" is not in requirements/domains.yml');
    expect(scan('c').problems[0]?.message).toBe('catalog requirements/gone.yml does not exist');
  });

  it('checks that the folders of the specs are domains and capabilities', () => {
    write('spec/web/shop/all.spec.ts', '');
    write('spec/web/shop/cart/ok.spec.ts', '');
    write('spec/api/bank/x.spec.ts', '');
    write('spec/web/shop/cards/x.spec.ts', '');
    expect(messages()).toEqual([
      'error spec/api/bank/x.spec.ts: domain "bank" is not in capabilities.yml or its catalog',
      'error spec/web/shop/cards/x.spec.ts: capability "cards" is not in capabilities.yml or its catalog',
    ]);
  });

  it('checks spec links in both directions', () => {
    write('spec/web/cart.spec.ts', SPEC.replace("testCase('SHOP-TC-0001')", "testCase('SHOP-TC-0009')"));
    write(
      'spec/web/login.spec.ts',
      "it('logs in', { annotation: [testCase('SHOP-TC-0001')] }, async () => {});",
    );
    write(
      'qa/library/shop/cart/SHOP-TC-0002.md',
      caseFile({
        id: 'SHOP-TC-0002',
        specs: '[spec/web/gone.spec.ts, "spec/web/cart.spec.ts#removes a product"]',
      }),
    );
    write('qa/library/shop/cart/SHOP-TC-0003.md', caseFile({ id: 'SHOP-TC-0003', status: 'obsolete' }));
    write('spec/api/old.spec.ts', "it('x', { annotation: [testCase('SHOP-TC-0003')] }, async () => {});");
    expect(messages()).toEqual([
      "warning qa/library/shop/cart/SHOP-TC-0001.md: spec/web/cart.spec.ts does not name this case – add annotation: [testCase('SHOP-TC-0001')] to the test",
      'error qa/library/shop/cart/SHOP-TC-0002.md: front matter: spec spec/web/gone.spec.ts does not exist',
      'error qa/library/shop/cart/SHOP-TC-0002.md: front matter: spec/web/cart.spec.ts has no test titled "removes a product"',
      "warning spec/api/old.spec.ts: testCase('SHOP-TC-0003') is obsolete",
      "error spec/web/cart.spec.ts: testCase('SHOP-TC-0009') is not in qa/library/",
      'warning qa/library/shop/cart/SHOP-TC-0001.md: spec/web/login.spec.ts names this case – add it to specs: [spec/web/login.spec.ts#<test title>]',
    ]);
  });
});

describe('qa/ with a library', () => {
  let root: string;
  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-qa-library-'));
    write('qa/library/capabilities.yml', CAPABILITIES);
    write('qa/library/shop/cart/SHOP-TC-0001.md', caseFile({ octane: '4711' }));
    write('spec/web/cart.spec.ts', SPEC);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('accepts library/, reports its problems and lists the cases in the index', () => {
    expect(scanQa(root, 'shop').library.cases).toHaveLength(1);
    expect(checkQa(root, 'shop').map((p) => `${p.level} ${p.file}: ${p.message}`)).toEqual([
      'warning qa/library/shop/cart/SHOP-TC-0001.md: octane id without octaneHash – publish it again to record the content hash',
      'error qa/README.md: is missing – run cova qa index',
    ]);
    expect(writeIndex(root, 'shop')).toBe(true);
    const index = fs.readFileSync(path.join(root, 'qa/README.md'), 'utf8');
    expect(index).toContain('## Test library');
    expect(index).toContain(
      '| shop | cart | [SHOP-TC-0001](library/shop/cart/SHOP-TC-0001.md) | A customer can add a product to the cart | automated | high | yes | reviewed | 4711 |',
    );
    expect(checkQa(root, 'shop').filter((p) => p.level === 'error')).toEqual([]);
  });

  it('says how to start a library when there is none', () => {
    expect(renderIndex('shop', { plans: [], sessions: [], pages: [] })).toContain(
      '## Test library\n\nNone yet',
    );
    expect(renderLibrarySection({ cases: [] })[2]).toContain('qa/library/<domain>/<capability>/<ID>.md');
  });
});
