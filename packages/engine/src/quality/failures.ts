import { createRedactor } from '@comdirect-qa/cova-core/reporting';

/** Who has to act on a failed test: the developers of the product, the authors of the test, or the owners of the stage. */
export type FailureKind = 'product' | 'test' | 'environment' | 'unclear';

export interface Verdict {
  kind: FailureKind;
  /** The sign it was judged by, in one sentence. */
  reason: string;
}

/** Signs in the error message, the most telling ones first. A suggestion – the tester decides. */
const SIGNS: Array<[FailureKind, RegExp, string]> = [
  [
    'environment',
    /ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|socket hang up|net::ERR_|NS_ERROR_/i,
    'The stage did not answer: the connection failed.',
  ],
  [
    'environment',
    /self[- ]signed certificate|unable to (?:verify|get) .*certificate|CERT_/i,
    'The certificate of the stage is not trusted.',
  ],
  ['environment', /page\.(?:goto|reload)[^\n]*Timeout/i, 'The page of the stage did not load in time.'],
  [
    'environment',
    /\b50[234]\b[^\n]*(?:gateway|unavailable)|(?:received(?: \w+)?|status(?: code)?)\W+50[234]\b/i,
    'The stage answered that it is not available (502, 503 or 504).',
  ],
  ['environment', /ORA-(?:12\d{3}|01017|28000)|NJS-5\d{2}/, 'The database refused the connection.'],
  [
    'environment',
    /Executable doesn't exist|browserType\.launch|(?:variable|secret)\b[^\n]*(?:missing|not set)|Missing[^\n]*(?:variable|secret)/i,
    'The machine is not set up: a browser or a secret is missing.',
  ],
  [
    'test',
    /strict mode violation/i,
    'The locator matches several elements – the test must say which one it means.',
  ],
  [
    'test',
    /ReferenceError|SyntaxError|TypeError|Cannot find module|is not a function/,
    'The code of the test itself failed.',
  ],
  [
    'test',
    /waiting for (?:locator|getBy)|locator\.\w+: (?:Timeout|Target)|element\(s\) not found|(?:become|be) (?:present|visible|clickable|active)/i,
    'An element was not found. Usually the page changed and the locator must follow – check that the element is not really missing.',
  ],
  [
    'product',
    /(?:received(?: \w+)?|status(?: code)?)\W+500\b|Internal Server Error/i,
    'The application answered with an internal error (500).',
  ],
  [
    'product',
    /AssertionError|\bexpect\(|Expected[^\n]*:[\s\S]*Received[^\n]*:|Expected [^\n]* to /i,
    'The application shows another result than the test expects.',
  ],
];

/** Judges a failure by its error message: product, test, environment – or unclear. */
export function classifyFailure(message: string): Verdict {
  const sign = SIGNS.find(([, pattern]) => pattern.test(message));
  return sign
    ? { kind: sign[0], reason: sign[2] }
    : { kind: 'unclear', reason: 'The error message does not say who has to act – read the trace.' };
}

/** A Jira ticket to copy: COVA drafts it, the tester creates it. */
export interface BugDraft {
  summary: string;
  /** Jira wiki markup. */
  description: string;
}

export interface BugFacts {
  title: string;
  location: string;
  project: string;
  stage: string;
  finished: number;
  error: string;
  /** The library case the test proves – the steps a developer can follow by hand. */
  testCase?: {
    id: string;
    title: string;
    preconditions: string[];
    steps: string[];
    expectedResults: string[];
  };
}

const redact = createRedactor({ bankIdentifiers: true });

/** The draft of a bug ticket for a failed test. Without passwords, tokens and bank data, whatever the error says. */
export function bugDraft(facts: BugFacts): BugDraft {
  const { testCase } = facts;
  const list = (title: string, sign: string, lines: string[] = []) =>
    lines.length ? ['', `h3. ${title}`, ...lines.map((line) => `${sign} ${line}`)] : [];
  const summary = (testCase?.title ?? facts.title.split(' › ').at(-1)!).slice(0, 180);
  const description = [
    `Found by the automated test {{${facts.title}}} on the stage *${facts.stage}*, ${new Date(facts.finished).toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
    ...list('Preconditions', '*', testCase?.preconditions),
    ...list('Steps', '#', testCase?.steps),
    ...list('Expected result', '*', testCase?.expectedResults),
    '',
    'h3. Actual result',
    '{code}',
    // {code} inside the message would end the block
    facts.error.replaceAll('{code}', '{ code }').trim() || 'see the report of the run',
    '{code}',
    '',
    'h3. Test',
    `* {{${facts.location}}} (${facts.project})`,
    ...(testCase ? [`* Test case ${testCase.id}`] : []),
  ].join('\n');
  return { summary: `[${facts.stage}] ${String(redact(summary))}`, description: String(redact(description)) };
}
