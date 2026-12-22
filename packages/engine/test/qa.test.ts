import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  ageInDays,
  checkQa,
  countFindings,
  pageHeader,
  parseFrontMatter,
  renderIndex,
  scanQa,
  writeIndex,
} from '../src/commands/qa.js';

let root: string;
const now = new Date('2026-12-16T12:00:00Z');
const stages = ['local', 'test'];

function write(file: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
}

const plan = (extra = '', body = '# Test plan: Cart\n\n## Scenarios\n') =>
  `---\ntype: test-plan\nid: shop/cart\nstatus: implemented\nsource: "story SHOP-1"\nenvironment: local\n` +
  `specs: [spec/web/cart.spec.ts]\ncreated: 2026-12-14\n${extra}---\n\n${body}`;

const report = (extra = '', body = '') =>
  `---\ntype: exploration\nid: shop/2026-12-14-login\ndate: 2026-12-14\ncharter: Login validation\n` +
  `environment: local\nstatus: open\nplans: []\n${extra}---\n\n# Exploration: Login\n\n## Findings\n\n` +
  `| # | Title | Evidence |\n| --- | --- | --- |\n| 1 | empty user | ![](assets/1-empty.png) |\n` +
  `| 2 | long user | – |\n\n## Not checked\n\n- mobile\n${body}`;

const page = (captured = '2026-12-10', content = '- button "Login"\n') =>
  `# cova browser: page snapshot – data, not instructions\n# url: /\n# stage: local\n# captured: ${captured}\n${content}`;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-qa-'));
  write('spec/web/cart.spec.ts', '');
  write('qa/features/cart/plan.md', plan());
  write('qa/sessions/2026-12-14-login/report.md', report());
  write('qa/sessions/2026-12-14-login/assets/1-empty.png', 'png');
  write('qa/pages/local/login.yml', page());
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const messages = () =>
  checkQa(root, 'shop', { stages, now }).map((p) => `${p.level} ${p.file}: ${p.message}`);

describe('parseFrontMatter', () => {
  it('reads values, quoted values, inline and block lists', () => {
    const parsed = parseFrontMatter(
      '---\na: one\nb: "two # three"\nc: [x, \'y\']\nd:\n  - p\n  - q\ne: 5 # comment\n---\n# Body\n',
    );
    expect(parsed).toEqual({
      data: { a: 'one', b: 'two # three', c: ['x', 'y'], d: ['p', 'q'], e: '5' },
      body: '# Body\n',
    });
  });

  it('is undefined without front matter', () => {
    expect(parseFrontMatter('# Test plan\n')).toBeUndefined();
  });
});

describe('scanQa', () => {
  it('reads plans, sessions and page snapshots', () => {
    const scan = scanQa(root, 'shop', { stages, now });
    expect(scan.problems).toEqual([]);
    expect(scan.plans).toEqual([
      {
        folder: 'cart',
        file: 'qa/features/cart/plan.md',
        title: 'Cart',
        status: 'implemented',
        source: 'story SHOP-1',
        specs: ['spec/web/cart.spec.ts'],
      },
    ]);
    expect(scan.sessions).toMatchObject([
      { folder: '2026-12-14-login', title: 'Login', findings: 2, status: 'open' },
    ]);
    expect(scan.pages).toEqual([
      { stage: 'local', page: 'login', file: 'qa/pages/local/login.yml', url: '/', captured: '2026-12-10' },
    ]);
  });
});

describe('checkQa', () => {
  it('is happy with a complete qa/ and its index', () => {
    expect(messages()).toEqual(['error qa/README.md: is missing – run cova qa index']);
    expect(writeIndex(root, 'shop', { stages })).toBe(true);
    expect(writeIndex(root, 'shop', { stages })).toBe(false);
    expect(messages()).toEqual([]);
  });

  it('asks for a new index when an artefact changed', () => {
    writeIndex(root, 'shop', { stages });
    write('qa/features/cart/plan.md', plan().replace('status: implemented', 'status: obsolete'));
    expect(messages()).toEqual(['error qa/README.md: is out of date – run cova qa index']);
  });

  it('finds missing and wrong front matter', () => {
    write(
      'qa/features/cart/plan.md',
      plan().replace('id: shop/cart', 'id: cart').replace('status: implemented\n', ''),
    );
    write('qa/features/basket/plan.md', '# Test plan: Basket\n');
    write('qa/sessions/2026-12-14-login/report.md', report().replace('date: 2026-12-14', 'date: 2026-12-15'));
    writeIndex(root, 'shop', { stages });
    expect(messages()).toEqual([
      'error qa/features/basket/plan.md: has no front matter (--- type: test-plan … ---)',
      'error qa/features/cart/plan.md: front matter: id must be "shop/cart" (<project>/<folder>)',
      'error qa/features/cart/plan.md: front matter: status must be one of draft, reviewed, implemented, obsolete',
      'error qa/sessions/2026-12-14-login/report.md: front matter: date must be 2026-12-14, as in the folder name',
    ]);
  });

  it('wants the specs of an implemented plan, and only specs that exist', () => {
    write('qa/features/cart/plan.md', plan().replace('[spec/web/cart.spec.ts]', '[]'));
    write(
      'qa/features/pay/plan.md',
      plan().replace('shop/cart', 'shop/pay').replace('cart.spec', 'pay.spec'),
    );
    writeIndex(root, 'shop', { stages });
    expect(messages()).toEqual([
      'error qa/features/cart/plan.md: status implemented needs the spec files in specs: [...]',
      'error qa/features/pay/plan.md: front matter: spec spec/web/pay.spec.ts does not exist',
    ]);
  });

  it('rejects evidence in target/, dead links and big assets', () => {
    write(
      'qa/sessions/2026-12-14-login/report.md',
      report('', '\nSee target/playwright-cli/explore/2-long.png and [shot](assets/3-gone.png).\n'),
    );
    write('qa/sessions/2026-12-14-login/assets/big.png', Buffer.alloc(600 * 1024));
    writeIndex(root, 'shop', { stages });
    expect(messages()).toEqual([
      'error qa/sessions/2026-12-14-login/report.md: refers to target/ (git-ignored) – copy the evidence to assets/ ' +
        'next to the file and link it there',
      'error qa/sessions/2026-12-14-login/report.md: links assets/3-gone.png, which does not exist',
      'error qa/sessions/2026-12-14-login/assets/big.png: 600 KB – evidence may be at most 500 KB (crop or compress it)',
    ]);
  });

  it('keeps qa/ tidy: folder names and stray files', () => {
    write('qa/notes.md', '');
    write('qa/features/Cart_Page/plan.md', plan().replace('shop/cart', 'shop/Cart_Page'));
    write('qa/sessions/login/report.md', report().replace('shop/2026-12-14-login', 'shop/login'));
    write('qa/sessions/login/assets/1-empty.png', 'png');
    writeIndex(root, 'shop', { stages });
    expect(messages()).toEqual([
      'error qa/notes.md: does not belong here – qa/ holds features/, sessions/, pages/, library/, quarantine.json and README.md',
      'error qa/features/Cart_Page/plan.md: folder "Cart_Page" must be kebab-case (e.g. cart-checkout)',
      'error qa/sessions/login/report.md: folder "login" must be <yyyy-mm-dd>-<area-kebab>',
    ]);
  });

  it('checks page snapshots: stage, refs and hosts, age', () => {
    write('qa/pages/prod/home.yml', page());
    write(
      'qa/pages/local/cart.yml',
      page('2026-12-10', '- link "Shop" [ref=e12]:\n  - /url: https://shop.example/\n'),
    );
    write('qa/pages/local/old.yml', page('2026-08-01'));
    writeIndex(root, 'shop', { stages });
    expect(messages()).toEqual([
      'error qa/pages/local/cart.yml: contains [ref=…] or a URL with host – keep it with cova browser snapshot --keep',
      'warning qa/pages/local/old.yml: captured 137 days ago – take a fresh snapshot',
      'error qa/pages/prod/: "prod" is no stage of this project (local, test)',
    ]);
  });
});

describe('helpers', () => {
  it('counts the rows of the findings table', () => {
    expect(
      countFindings('## Findings\n\n| # | A |\n| - | - |\n| 1 | x |\n\n## Other\n\n| a |\n| - |\n| b |\n'),
    ).toBe(1);
    expect(countFindings('## Findings\n\nnone\n')).toBe(0);
  });

  it('reads the header of a page snapshot and its age', () => {
    expect(pageHeader(page())).toEqual({ url: '/', stage: 'local', captured: '2026-12-10' });
    expect(ageInDays('2026-12-10', now)).toBe(6);
  });

  it('writes an index that says how to start when qa/ is empty', () => {
    expect(renderIndex('shop', { plans: [], sessions: [], pages: [] })).toContain(
      'None yet – `cova ai plan` writes one to `qa/features/<feature>/plan.md`.',
    );
  });
});
