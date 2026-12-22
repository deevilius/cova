/**
 * The invented world of the practice mode: tickets, requirement pages and builds of a made-up web shop. Nothing here
 * comes from a real system – the shop is the public demo application SauceDemo, the people do not exist.
 */

/** The signed-in tester, in every simulated service. */
export const PRACTICE_USER = 'Pat Practice';
/** Who wrote the requirements and answers questions about them. */
export const PRACTICE_AUTHOR = 'Robin Requirement';

export const PRACTICE_PROJECT = 'SHOP';
export const TEST_LEAD_FIELD = 'Test-Verantwortlicher';
/** The next release of the shop; most tickets belong to it. */
export const RELEASE = '2.4';
export const JENKINS_JOB = 'shop/regression';
export const SHARED_SPACE = '1001';
export const WORKSPACE = '1002';

export interface PracticePage {
  id: string;
  title: string;
  /** Confluence storage format. */
  storage: string;
}

export interface PracticeTicket {
  key: string;
  id: string;
  type: 'Epic' | 'Story' | 'Bug';
  summary: string;
  status: string;
  category: 'new' | 'indeterminate' | 'done';
  epic?: string;
  /** Ids of the Confluence pages linked to it (epics only): the business requirement. */
  pages?: string[];
  components: string[];
  labels: string[];
  fixVersion?: string;
  description: string;
}

/** The ticket that has a complete recorded path: requirement, cases, test, run. */
export const GUIDED_TICKET = 'SHOP-101';
export const GUIDED_PAGE = '4711001';

export const pages: PracticePage[] = [
  {
    id: GUIDED_PAGE,
    title: 'FA Order overview: delivery and payment information',
    storage:
      '<h1>Goal</h1><p>Before customers place an order they see how it is delivered and how it is paid.</p>' +
      '<h1>Requirements</h1><ol>' +
      '<li>The order overview shows the delivery method.</li>' +
      '<li>The order overview shows the payment method.</li>' +
      '<li>The information is shown quickly.</li></ol>',
  },
  {
    id: '4711002',
    title: 'FA Shopping cart',
    storage:
      '<h1>Goal</h1><p>Customers collect products in the cart and see at any time how many there are.</p>' +
      '<h1>Requirements</h1><ol>' +
      '<li>The cart symbol shows the number of products in the cart.</li>' +
      '<li>The cart lists every product with its name, its price and its quantity.</li>' +
      '<li>A customer can remove a product from the cart.</li></ol>',
  },
];

export const tickets: PracticeTicket[] = [
  {
    key: 'SHOP-100',
    id: '10100',
    type: 'Epic',
    summary: 'Checkout without surprises',
    status: 'In Progress',
    category: 'indeterminate',
    pages: [GUIDED_PAGE],
    components: ['Checkout'],
    labels: [],
    description: '',
  },
  {
    key: 'SHOP-110',
    id: '10110',
    type: 'Epic',
    summary: 'A clearer shopping cart',
    status: 'In Progress',
    category: 'indeterminate',
    pages: ['4711002'],
    components: ['Cart'],
    labels: [],
    description: '',
  },
  {
    key: 'SHOP-120',
    id: '10120',
    type: 'Epic',
    summary: 'Accessible shop',
    status: 'In Progress',
    category: 'indeterminate',
    components: ['Login'],
    labels: [],
    description: '',
  },
  {
    key: GUIDED_TICKET,
    id: '10101',
    type: 'Story',
    summary: 'Show delivery and payment information in the order overview',
    status: 'Ready for Test',
    category: 'indeterminate',
    epic: 'SHOP-100',
    components: ['Checkout'],
    labels: ['checkout'],
    fixVersion: RELEASE,
    description:
      'As a customer I want to see delivery and payment before I place an order.\n\n' +
      '*Acceptance criteria*\n' +
      '* The order overview shows the delivery method.\n' +
      '* The order overview shows the payment method.',
  },
  {
    key: 'SHOP-102',
    id: '10102',
    type: 'Bug',
    summary: 'The checkout message about the missing postal code is cut off',
    status: 'Ready for Test',
    category: 'indeterminate',
    components: ['Checkout'],
    labels: ['checkout'],
    fixVersion: RELEASE,
    description:
      'On a narrow window the message about the missing postal code is cut off.\n\n' +
      '*Steps*\n# Start the checkout\n# Enter first and last name only\n# Continue',
  },
  {
    key: 'SHOP-103',
    id: '10103',
    type: 'Story',
    summary: 'Order a product with name and postal code only',
    status: 'In Test',
    category: 'indeterminate',
    epic: 'SHOP-100',
    components: ['Checkout'],
    labels: ['checkout'],
    fixVersion: RELEASE,
    description: 'As a customer I want to order with as little input as possible.',
  },
  {
    key: 'SHOP-104',
    id: '10104',
    type: 'Story',
    summary: 'The cart shows how many products it holds',
    status: 'In Test',
    category: 'indeterminate',
    epic: 'SHOP-110',
    components: ['Cart'],
    labels: ['cart'],
    fixVersion: RELEASE,
    description: 'As a customer I want to see how many products are in my cart.',
  },
  {
    key: 'SHOP-105',
    id: '10105',
    type: 'Story',
    summary: 'Remove a product from the cart',
    status: 'Ready for Test',
    category: 'indeterminate',
    epic: 'SHOP-110',
    components: ['Cart'],
    labels: ['cart'],
    fixVersion: '2.5',
    description: 'As a customer I want to remove a product that I no longer need.',
  },
  {
    key: 'SHOP-106',
    id: '10106',
    type: 'Story',
    summary: 'Log in with the keyboard only',
    status: 'Open',
    category: 'new',
    epic: 'SHOP-120',
    components: ['Login'],
    labels: ['login'],
    fixVersion: '2.5',
    description: 'As a customer who does not use a mouse I want to log in with the keyboard.',
  },
  {
    key: 'SHOP-99',
    id: '10099',
    type: 'Story',
    summary: 'Log in to the shop',
    status: 'Done',
    category: 'done',
    components: ['Login'],
    labels: ['login'],
    fixVersion: '2.3',
    description: 'As a customer I want to log in.',
  },
];

export const versions = [
  { id: '1', name: '2.3', released: true, archived: false, releaseDate: '2026-11-03' },
  { id: '2', name: RELEASE, released: false, archived: false, releaseDate: '2027-02-02' },
  { id: '3', name: '2.5', released: false, archived: false },
];

export interface PracticeBuild {
  number: number;
  result: 'SUCCESS' | 'UNSTABLE' | 'FAILURE';
  timestamp: number;
  duration: number;
  counts?: { passCount: number; failCount: number; skipCount: number };
}

const HOUR = 3_600_000;

/** A nightly build for each of the last twelve nights: mostly green, one that broke, some with failed tests. */
export function builds(now: number): PracticeBuild[] {
  const failed: Record<number, number> = { 1: 2, 4: 1, 7: 3 };
  return Array.from({ length: 12 }, (_, age): PracticeBuild => {
    const base = { number: 212 - age, timestamp: now - 9 * HOUR - age * 24 * HOUR };
    if (age === 9) {
      return { ...base, result: 'FAILURE', duration: 48_000 };
    }
    const failCount = failed[age] ?? 0;
    return {
      ...base,
      result: failCount ? 'UNSTABLE' : 'SUCCESS',
      duration: 312_000 + ((age * 37) % 60) * 1000,
      counts: { passCount: 64 - failCount, failCount, skipCount: 1 },
    };
  });
}
