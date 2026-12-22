import fs from 'node:fs';
import path from 'node:path';

import type { SessionEvents } from '@comdirect-qa/cova-engine/ai/session.js';
import {
  type LibraryCase,
  renderTestCase,
  scanLibrary,
  type TestCase,
} from '@comdirect-qa/cova-engine/commands/library.js';
import { pageIdOf } from '@comdirect-qa/cova-engine/quality/automation.js';

import type { ChatBackend } from '../chat.js';
import { GUIDED_PAGE, GUIDED_TICKET, pages, tickets } from './data.js';
import type { PracticeServices } from './services.js';
import { PRACTICE_PROJECT_NAME } from './workspace.js';

/**
 * Recorded agents for the practice mode: no GitHub Copilot, no licence, always the same answers. They follow the way
 * of the real agents – say what they do, ask before every file and command (through the same guard rails), and write
 * real files into the practice workspace.
 */

const OPTIONS = [
  { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
];

const RECORDED = 'This is a recorded answer of the practice mode – no AI is involved.';

/** The steps an agent can take; every change waits for the tester's OK. */
class Steps {
  private next = 1;

  constructor(
    private readonly root: string,
    private readonly sessionId: string,
    private readonly events: SessionEvents,
    readonly signal: () => boolean,
  ) {}

  say(text: string): void {
    this.events.text(`${text}\n\n`);
  }

  private async ask(call: Parameters<SessionEvents['toolCall']>[0]): Promise<boolean> {
    this.events.toolCall({ ...call, status: 'pending' });
    const answer = await this.events.permission({
      sessionId: this.sessionId,
      toolCall: call,
      options: OPTIONS,
    });
    return answer === 'allow' && !this.signal();
  }

  /** Writes a file of the workspace after the OK of the tester. */
  async write(file: string, newText: string): Promise<boolean> {
    const absolute = path.join(this.root, file);
    const oldText = fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') : null;
    const id = `practice-${this.next++}`;
    const allowed = await this.ask({
      toolCallId: id,
      title: `${oldText === null ? 'Create' : 'Change'} ${file}`,
      kind: 'edit',
      content: [{ type: 'diff', path: absolute, oldText, newText }],
    });
    if (allowed) {
      fs.mkdirSync(path.dirname(absolute), { recursive: true });
      fs.writeFileSync(absolute, newText);
    }
    this.events.toolCallUpdate({ toolCallId: id, status: allowed ? 'completed' : 'failed' });
    return allowed;
  }

  /** A command that the practice mode does itself instead of starting it. */
  async command(command: string, run: () => void): Promise<boolean> {
    const id = `practice-${this.next++}`;
    const allowed = await this.ask({
      toolCallId: id,
      title: command,
      kind: 'execute',
      rawInput: { command },
    });
    if (allowed) {
      run();
    }
    this.events.toolCallUpdate({ toolCallId: id, status: allowed ? 'completed' : 'failed' });
    return allowed;
  }
}

type Turn = (steps: Steps, text: string) => Promise<void>;

// ---------------------------------------------------------------------------------------------------------------
// Requirement analyst

const QUESTIONS: Record<string, string[]> = {
  [GUIDED_PAGE]: [
    'Requirement 3 says "quickly": within how many seconds must the information be visible?',
    'Which delivery methods are there, and what does the overview show for each of them?',
    'What does a customer see when the delivery method is not known yet?',
  ],
  '4711002': [
    'Which is the highest quantity the cart symbol shows (99+)?',
    'Is a removal undone with "Undo"?',
  ],
};

function analyst(services: PracticeServices): Turn {
  let target: { id: string; page: boolean } | undefined;
  let questions: string[] = [];
  return async (steps, text) => {
    if (target && /\b(post|yes|ok|ja)\b/i.test(text) && questions.length) {
      const { id, page } = target;
      const command = `npx cova ${page ? 'confluence' : 'jira'} comment ${id} --file target/requirements-review/${id}.md --yes`;
      const body = questions.map((question, index) => `${index + 1}. ${question}`);
      const posted = await steps.command(command, () => {
        if (page) {
          services.commentOnPage(id, `<p>Questions:</p>${body.map((line) => `<p>${line}</p>`).join('')}`);
        } else {
          services.commentOnTicket(id, body.join('\n'));
        }
      });
      if (posted) {
        questions = [];
        steps.say(
          page
            ? `The comment is on the page, and the author has already answered. Check the requirement again: then there are no open questions.`
            : `The comment is on ${id}.`,
        );
      } else {
        steps.say('Not posted. The draft stays where it is.');
      }
      return;
    }
    const page = pages.find((entry) => entry.id === pageIdOf(text) || text.includes(entry.id));
    const ticket = tickets.find((entry) => new RegExp(`\\b${entry.key}\\b`).test(text));
    if (!page && !ticket) {
      steps.say(
        `${RECORDED} The analyst knows the requirement pages and tickets of the practice shop: start it from a ticket on Home.`,
      );
      return;
    }
    const id = page?.id ?? ticket!.key;
    target = { id, page: Boolean(page) };
    const answered = (page ? services.pageComments(id) : services.jiraComments(id)).length > 0;
    questions = answered
      ? []
      : (QUESTIONS[id] ?? ['Which windows and devices does this apply to?', 'What is the expected result?']);
    steps.say(`I read "${page?.title ?? ticket!.summary}" and check it against requirements/catalog.md.`);
    const draft = questions.length
      ? `Questions:\n\n${questions.map((question, index) => `${index + 1}. ${question}`).join('\n')}\n`
      : 'No questions.\n';
    const written = await steps.write(`target/requirements-review/${id}.md`, draft);
    if (!written) {
      steps.say('Understood, I write no draft.');
      questions = [];
      return;
    }
    steps.say(
      questions.length
        ? `I have ${questions.length} questions for the author:\n\n${draft}\nReview the draft. Answer **post** and I post it as a comment.`
        : 'All questions are answered: the requirement is clear. Next: design the test cases of the ticket.',
    );
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Planner: test cases for the library, and the plan of an automation

type CaseIdea = Pick<
  TestCase,
  'title' | 'capability' | 'priority' | 'regression' | 'preconditions' | 'steps' | 'expectedResults'
>;

const inOverview = [
  'Open the cart and start the checkout',
  'Enter first name, last name and postal code (generated test data)',
  'Continue to the overview',
];

const CASE_IDEAS: Record<string, CaseIdea[]> = {
  [GUIDED_TICKET]: [
    {
      title: 'A customer sees the delivery method before placing an order',
      capability: 'checkout',
      priority: 'high',
      regression: true,
      preconditions: ['logged in as `customer`, "Sauce Labs Backpack" is in the cart'],
      steps: inOverview,
      expectedResults: ['the overview shows the delivery method "Free Pony Express Delivery!"'],
    },
    {
      title: 'A customer sees the payment method before placing an order',
      capability: 'checkout',
      priority: 'high',
      regression: true,
      preconditions: ['logged in as `customer`, "Sauce Labs Backpack" is in the cart'],
      steps: inOverview,
      expectedResults: ['the overview shows the payment method "SauceCard #31337"'],
    },
    {
      title: 'The layout of the order overview is readable on a narrow window',
      capability: 'checkout',
      priority: 'low',
      regression: false,
      preconditions: ['logged in as `customer`, "Sauce Labs Backpack" is in the cart'],
      steps: inOverview,
      expectedResults: ['delivery and payment method are completely readable'],
    },
  ],
  'SHOP-106': [
    {
      title: 'A customer can log in with the keyboard only',
      capability: 'login',
      priority: 'high',
      regression: true,
      preconditions: ['the login is open, the mouse is not used'],
      steps: ['Enter user name and password, moving on with the Tab key', 'Confirm with the Enter key'],
      expectedResults: ['the products are shown'],
    },
  ],
};

function gherkinOf(idea: CaseIdea): string {
  const lines = (word: string, values: string[]) =>
    values.map((value, index) => `  ${index ? 'And' : word} ${value.replace(/`/g, '')}`);
  return [
    `Scenario: ${idea.title}`,
    ...lines('Given', idea.preconditions),
    ...lines('When', idea.steps),
    ...lines('Then', idea.expectedResults),
  ].join('\n');
}

const libraryOf = (root: string) =>
  scanLibrary(path.join(root, 'projects', PRACTICE_PROJECT_NAME), PRACTICE_PROJECT_NAME);

async function designCases(root: string, steps: Steps, text: string): Promise<void> {
  const ticket = /"jira: \[([A-Z][A-Z0-9]*-\d+)\]"/.exec(text)?.[1] ?? /\bSHOP-\d+\b/.exec(text)?.[0];
  const ideas = ticket ? CASE_IDEAS[ticket] : undefined;
  const library = libraryOf(root);
  if (!ticket || !ideas || library.cases.some((testCase) => testCase.jira.includes(ticket))) {
    steps.say(
      `${RECORDED} There are recorded test cases for ${Object.keys(CASE_IDEAS).join(' and ')}, as long as they have none yet. ` +
        'You can write your own case with "New case" in the library.',
    );
    return;
  }
  const first = Number(/Start at id [A-Z0-9]+-TC-(\d+)/.exec(text)?.[1] ?? 1);
  const gherkin = text.includes('Also write a "## Gherkin" section');
  steps.say(
    `I read ${ticket}, its requirement and the library: nothing covers it yet. I write ${ideas.length} ${ideas.length === 1 ? 'case' : 'cases'}, one file each.`,
  );
  const written: string[] = [];
  for (const [index, idea] of ideas.entries()) {
    const id = `${library.prefix}-TC-${String(first + index).padStart(4, '0')}`;
    const domain = library.capabilities.find(({ name }) => name === idea.capability)?.domain ?? 'shop';
    const saved = await steps.write(
      `projects/${PRACTICE_PROJECT_NAME}/qa/library/${domain}/${idea.capability}/${id}.md`,
      renderTestCase(
        {
          ...idea,
          id,
          kind: 'manual',
          status: 'draft',
          specs: [],
          tags: [],
          jira: [ticket],
          fields: { risk: idea.priority === 'low' ? 'low' : 'high' },
          ...(gherkin ? { gherkin: gherkinOf(idea) } : {}),
        },
        library.definition,
      ),
    );
    if (steps.signal()) {
      return;
    }
    if (saved) {
      written.push(`- ${id} ${idea.title}`);
    }
  }
  steps.say(
    written.length
      ? `Written as drafts:\n\n${written.join('\n')}\n\nEnd the session and review them in the ticket.`
      : 'Nothing written.',
  );
}

const SPEC = 'spec/web/shop/checkout/order-overview.spec.ts';
const PLAN = `projects/${PRACTICE_PROJECT_NAME}/qa/features/order-overview/plan.md`;
const TESTS = [
  {
    match: /delivery method/i,
    title: 'shows the delivery method before the order',
    question: 'delivery',
    expected: 'Free Pony Express Delivery!',
  },
  {
    match: /payment method/i,
    title: 'shows the payment method before the order',
    question: 'payment',
    expected: 'SauceCard #31337',
  },
];

/** The cases of the guided ticket that the recorded tests cover, with their test. */
const automatable = (root: string) =>
  libraryOf(root)
    .cases.filter((testCase) => testCase.jira.includes(GUIDED_TICKET) && testCase.status !== 'obsolete')
    .flatMap((testCase) => {
      const test = TESTS.find(({ match }) => match.test(testCase.title));
      return test ? [{ testCase, test }] : [];
    });

async function planAutomation(root: string, steps: Steps, text: string): Promise<void> {
  const chosen = automatable(root).filter(({ testCase }) => text.includes(testCase.id));
  if (chosen.length === 0) {
    steps.say(
      `${RECORDED} There is a recorded automation for the delivery and payment cases of ${GUIDED_TICKET}: design its cases first, then choose them under "Automate".`,
    );
    return;
  }
  steps.say(
    'The checkout has Screenplay blocks up to the overview. Only the questions for the two texts are missing.',
  );
  const written = await steps.write(
    PLAN,
    [
      '---',
      'type: test-plan',
      'id: demo/order-overview',
      'status: draft',
      `source: '${GUIDED_TICKET}'`,
      'environment: demo',
      'specs: []',
      'sessions: []',
      `created: ${new Date().toISOString().slice(0, 10)}`,
      '---',
      '',
      '# Test plan: Delivery and payment information in the order overview',
      '',
      '## Scenarios',
      '',
      '| #   | Test title (it) | Tags | Spec file | Expected result |',
      '| --- | --- | --- | --- | --- |',
      ...chosen.map(
        ({ testCase, test }, index) =>
          `| ${index + 1} | ${test.title} (${testCase.id}) | @regression | ${SPEC} | "${test.expected}" |`,
      ),
      '',
      '## Building blocks',
      '',
      '- Reuse: `LogInAs`, `AddToCart`, `OpenCart`, `StartCheckout`, `EnterCustomerInformation`.',
      '- New: `OrderOverview.delivery()` and `OrderOverview.payment()`.',
      '',
    ].join('\n'),
  );
  steps.say(
    written ? 'The plan is ready. End the session: the next step is to write the tests.' : 'Nothing written.',
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Generator

const PAGE_OBJECT = `import { By, PageElement, Text } from '@serenity-js/web';

/** Delivery and payment on the overview, the last page before the order. */
export const OrderOverview = {
  delivery: () =>
    Text.of(
      PageElement.located(By.css('[data-test="shipping-info-value"]')).describedAs('delivery method'),
    ),
  payment: () =>
    Text.of(PageElement.located(By.css('[data-test="payment-info-value"]')).describedAs('payment method')),
};
`;

const specSource = (
  chosen: ReturnType<typeof automatable>,
) => `import { Ensure, equals } from '@serenity-js/assertions';
import { describe, it, testCase, testData } from '@comdirect-qa/cova-core';

import { StartCheckout } from '../../../../src/screenplay/shop/cart';
import { EnterCustomerInformation, OrderOverview } from '../../../../src/screenplay/shop/checkout';
import { AddToCart, OpenCart } from '../../../../src/screenplay/shop/inventory';
import { LogInAs } from '../../../../src/screenplay/shop/login';

describe('Order overview', () => {
${chosen
  .map(
    ({ testCase, test }) => `  it(
    '${test.title}',
    { tag: ['@regression'], annotation: [testCase('${testCase.id}')] },
    async ({ actor }) => {
      await actor.attemptsTo(
        LogInAs('customer'),
        AddToCart('Sauce Labs Backpack'),
        OpenCart(),
        StartCheckout(),
        EnterCustomerInformation({
          firstName: testData.person.firstName(),
          lastName: testData.person.lastName(),
          postalCode: testData.location.zipCode(),
        }),
        Ensure.that(OrderOverview.${test.question}(), equals('${test.expected}')),
      );
    },
  );`,
  )
  .join('\n\n')}
});
`;

async function writeTests(root: string, steps: Steps): Promise<void> {
  const project = `projects/${PRACTICE_PROJECT_NAME}`;
  const plan = path.join(root, PLAN);
  const planned = fs.existsSync(plan) ? fs.readFileSync(plan, 'utf8') : '';
  const chosen = automatable(root).filter(({ testCase }) => planned.includes(testCase.id));
  if (chosen.length === 0) {
    steps.say(`${RECORDED} Plan the automation of ${GUIDED_TICKET} first – its tests are recorded.`);
    return;
  }
  steps.say('I add the questions of the overview, the spec, and link every case to its test.');
  const index = `${project}/src/screenplay/shop/checkout/index.ts`;
  const exports = fs.readFileSync(path.join(root, index), 'utf8');
  const files: Array<[file: string, content: string]> = [
    [`${project}/src/screenplay/shop/checkout/OrderOverview.ts`, PAGE_OBJECT],
    [index, exports.includes('./OrderOverview') ? exports : `${exports}export * from './OrderOverview';\n`],
    [`${project}/${SPEC}`, specSource(chosen)],
    ...chosen.map(({ testCase, test }): [string, string] => [
      `${project}/${testCase.file}`,
      renderTestCase(linked(testCase, test.title), libraryOf(root).definition),
    ]),
  ];
  for (const [file, content] of files) {
    if (!(await steps.write(file, content))) {
      steps.say('Stopped – the tests are not complete without this file.');
      return;
    }
  }
  steps.say(
    `Done: ${chosen.length === 1 ? 'one test' : `${chosen.length} tests`} in ${SPEC}. End the session and run it.`,
  );
}

const linked = (testCase: LibraryCase, title: string): TestCase => ({
  ...testCase,
  kind: 'automated',
  specs: [{ file: SPEC, test: title }],
});

// ---------------------------------------------------------------------------------------------------------------

function turnOf(agent: string, root: string, services: PracticeServices): Turn {
  switch (agent) {
    case 'cova-analyst':
      return analyst(services);
    case 'cova-planner':
      return (steps, text) =>
        /Write draft test cases for the test library/.test(text)
          ? designCases(root, steps, text)
          : planAutomation(root, steps, text);
    case 'cova-generator':
      return (steps) => writeTests(root, steps);
    default:
      return async (steps) =>
        steps.say(
          `${RECORDED} Recorded are the way from the requirement to the test of ${GUIDED_TICKET}: analyse, design, plan, write. ` +
            'This agent needs GitHub Copilot – start Studio without the practice mode.',
        );
  }
}

/** The agents of the practice mode, for {@link ChatManager}. */
export function recordedAgents(services: PracticeServices): ChatBackend {
  let sessions = 0;
  return async ({ agent, cwd, events }) => {
    const sessionId = `practice-${++sessions}`;
    const turn = turnOf(agent, cwd, services);
    let cancelled = false;
    let closed = false;
    const steps = new Steps(cwd, sessionId, events, () => cancelled || closed);
    return {
      session: {
        sessionId,
        prompt: async (text) => {
          cancelled = false;
          await turn(steps, text);
          return cancelled ? 'cancelled' : 'end_turn';
        },
        cancel: () => {
          cancelled = true;
        },
      },
      close: () => {
        closed = true;
      },
    };
  };
}
