import fs from 'node:fs';
import path from 'node:path';

import { type LibraryCase, renderTestCase, scanLibrary } from '@comdirect-qa/cova-engine/commands/library.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import { forgetRules, loadRules, RULES_FILE } from '@comdirect-qa/cova-engine/rules.js';
import { octaneInputOf } from '@comdirect-qa/cova-engine/quality/octane.js';
import { historyKey, TEST_HISTORY_FILE } from '@comdirect-qa/cova-engine/quality/testHistory.js';
import { findWorkspace, type Workspace } from '@comdirect-qa/cova-engine/workspace.js';
import { formatScript, textToHtml } from '@comdirect-qa/cova-integrations';

import type { OctaneRecord } from './services.js';

/** The project the practice mode works on, a copy of `projects/demo`. */
export const PRACTICE_PROJECT_NAME = 'demo';
const COPIED = ['requirements', path.join('.github', 'agents'), 'cova.rules.ts', 'rules'];

/** Everything the practice mode writes stays here: git-ignored, below the packages that Node.js finds upwards. */
export function practiceRoot(root: string): string {
  return path.join(root, 'target', 'practice');
}

const isContent = (source: string) =>
  !['node_modules', 'target'].includes(path.basename(source)) &&
  // secrets of the real project stay where they are
  !/^\.env(?!\.example$)/.test(path.basename(source));

/**
 * A fresh copy of the demo project as a workspace of its own, so that cases, plans and specs written while practising
 * never end up in the repository. What an earlier practice session left is replaced.
 */
export function preparePracticeWorkspace(root: string): Workspace {
  const project = path.join(root, 'projects', PRACTICE_PROJECT_NAME);
  if (!fs.existsSync(path.join(project, 'package.json'))) {
    throw new CliError(
      `The practice mode needs the project ${path.join('projects', PRACTICE_PROJECT_NAME)} – it is not in ${root}.`,
    );
  }
  const target = practiceRoot(root);
  // the record and the log of the running Studio are in target/, everything else starts again
  for (const entry of ['projects', 'requirements', '.github', 'rules', 'cova.rules.ts', 'package.json']) {
    fs.rmSync(path.join(target, entry), { recursive: true, force: true });
  }
  for (const entry of [
    'requirements-review',
    'ai-audit',
    path.join('.cova', 'history.json'),
    path.join('.cova', 'tests.json'),
  ]) {
    fs.rmSync(path.join(target, 'target', entry), { recursive: true, force: true });
  }
  fs.mkdirSync(target, { recursive: true });
  for (const entry of COPIED.filter((candidate) => fs.existsSync(path.join(root, candidate)))) {
    fs.cpSync(path.join(root, entry), path.join(target, entry), { recursive: true });
  }
  const copy = path.join(target, 'projects', PRACTICE_PROJECT_NAME);
  fs.cpSync(project, copy, { recursive: true, filter: isContent });

  writeJson(path.join(target, 'package.json'), {
    name: 'cova-practice',
    private: true,
    workspaces: ['projects/*'],
  });
  const manifest = JSON.parse(fs.readFileSync(path.join(copy, 'package.json'), 'utf8')) as {
    cova?: Record<string, unknown>;
  };
  // the demo project has nothing to do with Octane; here it has, to practise publishing
  manifest.cova = { ...manifest.cova, title: 'Practice shop', octane: true };
  writeJson(path.join(copy, 'package.json'), manifest);
  return findWorkspace(target)!;
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

const RISK_OF = { low: 'low', medium: 'medium', high: 'high', critical: 'high' } as const;

type NewCase = Omit<LibraryCase, 'hash' | 'file' | 'domain'> & { domain: string };

const newCase = (fields: Partial<NewCase> & Pick<NewCase, 'id' | 'title' | 'capability'>): NewCase => ({
  domain: 'shop',
  kind: 'manual',
  priority: 'medium',
  regression: true,
  status: 'reviewed',
  specs: [],
  tags: [],
  jira: [],
  preconditions: [],
  steps: [],
  expectedResults: [],
  ...fields,
});

/** Cases of the tickets that are already under way. */
const NEW_CASES: NewCase[] = [
  newCase({
    id: 'SAUCE-TC-0007',
    title: 'The message about a missing postal code is readable on a narrow window',
    capability: 'checkout',
    regression: false,
    status: 'draft',
    jira: ['SHOP-102'],
    preconditions: ['logged in as `customer`, a product is in the cart', 'the window is 360 pixels wide'],
    steps: ['Open the cart and start the checkout', 'Enter first and last name only', 'Continue'],
    expectedResults: ['the message "Error: Postal Code is required" is completely readable'],
  }),
  newCase({
    id: 'SAUCE-TC-0008',
    title: 'A customer can remove a product from the cart',
    capability: 'cart',
    priority: 'high',
    jira: ['SHOP-105'],
    preconditions: ['logged in as `customer`, "Sauce Labs Backpack" is in the cart'],
    steps: ['Open the cart', 'Remove "Sauce Labs Backpack"'],
    expectedResults: ['the cart is empty', 'the cart symbol shows no number'],
  }),
  newCase({
    id: 'SAUCE-TC-0009',
    title: 'The other products stay in the cart after a removal',
    capability: 'cart',
    jira: ['SHOP-105'],
    preconditions: ['logged in as `customer`, two products are in the cart'],
    steps: ['Open the cart', 'Remove one of the two products'],
    expectedResults: ['the cart lists the other product', 'the cart symbol shows 1'],
  }),
];

/** Cases of the demo project that already are in Octane, and the ticket they belong to. */
const PUBLISHED: Record<string, { ticket: string; octane: string; changed?: boolean }> = {
  'SAUCE-TC-0003': { ticket: 'SHOP-104', octane: '2003', changed: true },
  'SAUCE-TC-0005': { ticket: 'SHOP-103', octane: '2005' },
  'SAUCE-TC-0006': { ticket: 'SHOP-103', octane: '2006' },
};

/** The rules of the demo project plus a field and a section of its own, one of them mandatory – to try the form. */
const RULES = `import { defineRules } from '@comdirect-qa/cova-core/rules';

import { titleWithoutTechnique } from './rules/titleWithoutTechnique';

export default defineRules({
  testCase: {
    fields: {
      risk: {
        label: 'Risk',
        description: 'what a failure would mean for the customer',
        values: ['low', 'medium', 'high'],
        required: ['reviewed', 'published'],
      },
    },
    sections: {
      testData: { heading: 'Test data', description: 'customers and products, one per line' },
    },
  },
  customRules: [titleWithoutTechnique],
});
`;

/** Adds the cases of the practice tickets to the library copy; returns the tests Octane has from the start. */
export function seedLibrary(projectRoot: string): Array<Omit<OctaneRecord, 'last_modified'>> {
  // read before the new rules apply: the cases of the demo project know no "risk"
  const { cases } = scanLibrary(projectRoot, PRACTICE_PROJECT_NAME);
  fs.writeFileSync(path.join(projectRoot, RULES_FILE), RULES);
  forgetRules();
  const definition = loadRules(projectRoot).testCase;
  const write = (file: string, testCase: Parameters<typeof renderTestCase>[0]) => {
    const absolute = path.join(projectRoot, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(
      absolute,
      renderTestCase({ ...testCase, fields: { risk: RISK_OF[testCase.priority] } }, definition),
    );
  };
  for (const testCase of NEW_CASES) {
    write(`qa/library/${testCase.domain}/${testCase.capability}/${testCase.id}.md`, testCase);
  }
  const tests: Array<Omit<OctaneRecord, 'last_modified'>> = [];
  for (const testCase of cases) {
    const seed = PUBLISHED[testCase.id];
    if (!seed) {
      write(testCase.file, testCase);
      continue;
    }
    write(testCase.file, {
      ...testCase,
      jira: [seed.ticket],
      octane: seed.octane,
      // the hash of another content: the case went on after it was published
      octaneHash: seed.changed ? '0000000000000000' : testCase.hash,
      octaneKind: 'automated',
      status: 'published',
    });
    const { input } = octaneInputOf(PRACTICE_PROJECT_NAME, testCase, definition);
    tests.push({
      id: seed.octane,
      subtype: 'test_automated',
      name: input.name,
      description: textToHtml(input.description ?? ''),
      ...(input.steps ? { script: formatScript(input.steps) } : {}),
      component: input.component,
      package: input.package,
      class_name: input.className,
    });
  }
  return tests;
}

interface PracticeTest {
  file: string;
  title: string;
  case?: string;
  /** Error of the first attempt; with `flaky` the second one passed. */
  error?: string;
  flaky?: boolean;
  project?: string;
  /** The last eight runs, see `quality/testHistory.ts`; without: all passed. */
  outcomes?: string;
}

/** The last run: one failure of each kind – the product, the test, the environment – and one unstable test. */
const LAST_RUN: PracticeTest[] = [
  {
    file: 'web/shop/login/login.spec.ts',
    title: 'lets a customer log in and see the products',
    case: 'SAUCE-TC-0001',
  },
  {
    file: 'web/shop/cart/cart.spec.ts',
    title: 'lets a customer add products to the cart',
    case: 'SAUCE-TC-0003',
    error:
      "AssertionError: Expected the text of cart badge to equal '2'\n\nExpected string: '2'\nReceived string: '1'",
    outcomes: 'pppppppf',
  },
  {
    file: 'web/shop/checkout/checkout.spec.ts',
    title: 'lets a customer order a product',
    case: 'SAUCE-TC-0005',
  },
  {
    file: 'web/shop/checkout/checkout.spec.ts',
    title: 'asks for the first name when it is missing',
    case: 'SAUCE-TC-0006',
    error:
      'TimeoutError: locator.click: Timeout 10000ms exceeded.\nCall log:\n  - waiting for locator(\'[data-test="continue"]\')',
    outcomes: 'pppppppf',
  },
  {
    file: 'web/shop/inventory/footer-copyright.spec.ts',
    title: 'shows the current-year copyright and policy text in the product overview footer',
    error: "TimeoutError: page.goto: Timeout 30000ms exceeded.\nnavigating to 'https://www.saucedemo.com/'",
    flaky: true,
    outcomes: 'plpfplpl',
  },
  {
    file: 'api/booking/bookings/bookings.spec.ts',
    title: 'stores a new booking exactly as it was sent',
    project: 'demo-api',
    error: 'Error: connect ECONNREFUSED 127.0.0.1:443',
    outcomes: 'pppepppe',
  },
];

/** The report of the last run and the trend, as `cova run` would have left them. */
export function seedResults(root: string, projectRoot: string, now: number): void {
  const started = new Date(now - 2 * 3_600_000).toISOString();
  const suites = LAST_RUN.map((test, index) => ({
    title: test.file,
    file: test.file,
    specs: [
      {
        title: test.title,
        file: test.file,
        line: 18 + index,
        tests: [
          {
            projectName: test.project ?? 'demo-chromium',
            status: test.error ? (test.flaky ? 'flaky' : 'unexpected') : 'expected',
            annotations: test.case ? [{ type: 'test-case', description: test.case }] : [],
            results: [
              ...(test.error
                ? [
                    {
                      status: 'failed',
                      retry: 0,
                      duration: 6_200,
                      startTime: started,
                      error: { message: test.error },
                      attachments: [],
                    },
                  ]
                : []),
              ...(test.error && !test.flaky
                ? []
                : [
                    {
                      status: 'passed',
                      retry: test.flaky ? 1 : 0,
                      duration: 3_400,
                      startTime: started,
                      attachments: [],
                    },
                  ]),
            ],
          },
        ],
      },
    ],
  }));
  const counts = {
    passed: LAST_RUN.filter((test) => !test.error).length,
    failed: LAST_RUN.filter((test) => test.error && !test.flaky).length,
    flaky: LAST_RUN.filter((test) => test.flaky).length,
    skipped: 0,
  };
  const file = path.join(projectRoot, 'target', 'demo', 'results.json');
  writeJson(file, {
    config: { rootDir: path.join(projectRoot, 'spec') },
    stats: {
      startTime: started,
      duration: 41_000,
      expected: counts.passed,
      unexpected: counts.failed,
      flaky: counts.flaky,
      skipped: 0,
    },
    suites,
    errors: [],
  });
  const finished = new Date(now - 2 * 3_600_000);
  fs.utimesSync(file, finished, finished);

  // the last runs of every test: one is unstable since days, one failed for the first time
  writeJson(
    path.join(root, TEST_HISTORY_FILE),
    Object.fromEntries(
      LAST_RUN.map((test) => [
        historyKey(PRACTICE_PROJECT_NAME, 'demo', `spec/${test.file}#${test.title}`),
        { outcomes: test.outcomes ?? 'pppppppp', last: finished.getTime() },
      ]),
    ),
  );

  const failures = [0, 1, 0, 0, 2, 0, 0, counts.failed];
  writeJson(
    path.join(root, 'target', '.cova', 'history.json'),
    failures.map((failed, index) => {
      const last = index === failures.length - 1;
      return {
        project: PRACTICE_PROJECT_NAME,
        stage: 'demo',
        finished: finished.getTime() - (failures.length - 1 - index) * 24 * 3_600_000,
        passed: last ? counts.passed : LAST_RUN.length - failed,
        failed,
        flaky: last ? counts.flaky : 0,
        skipped: 0,
        duration: 38_000 + index * 450,
      };
    }),
  );
}
