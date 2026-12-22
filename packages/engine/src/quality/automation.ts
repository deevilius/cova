import fs from 'node:fs';
import path from 'node:path';

import type { LibraryCase } from '../commands/library.js';
import { frontMatterList, frontMatterText, parseFrontMatter } from '../commands/frontMatter.js';
import { loadRules } from '../rules.js';

/** The criteria file, relative to the repository root. */
export const AUTOMATION_CRITERIA_FILE = 'requirements/automation-criteria.md';

/** Points per criterion, the threshold of a suggestion and the words that keep a case manual. */
export interface AutomationCriteria {
  threshold: number;
  regression: number;
  priority: number;
  screenplay: number;
  acceptance: number;
  clarified: number;
  outsideBrowser: string[];
  judgement: string[];
}

export const DEFAULT_AUTOMATION_CRITERIA: AutomationCriteria = {
  threshold: 5,
  regression: 3,
  priority: 2,
  screenplay: 2,
  acceptance: 1,
  clarified: 1,
  outsideBrowser: [
    'TAN',
    'SMS',
    'letter',
    'by post',
    'mail',
    'second person',
    'four-eyes',
    'Brief',
    'Zweitperson',
    'Post',
  ],
  judgement: ['layout', 'looks', 'readab', 'understandab', 'explor', 'visual', 'appearance'],
};

/**
 * The criteria for a project: `requirements/automation-criteria.md` of the repository, then `automation` in
 * `cova.rules.ts`. What neither sets keeps its default.
 */
export function loadAutomationCriteria(root: string, projectRoot = root): AutomationCriteria {
  return { ...criteriaFile(root), ...loadRules(projectRoot).automation };
}

function criteriaFile(root: string): AutomationCriteria {
  const file = path.join(root, AUTOMATION_CRITERIA_FILE);
  const parsed = fs.existsSync(file) ? parseFrontMatter(fs.readFileSync(file, 'utf8')) : undefined;
  if (!parsed) {
    return DEFAULT_AUTOMATION_CRITERIA;
  }
  const number = (key: keyof AutomationCriteria) => {
    const value = Number(frontMatterText(parsed.data, key));
    return Number.isFinite(value) && frontMatterText(parsed.data, key) !== undefined
      ? value
      : (DEFAULT_AUTOMATION_CRITERIA[key] as number);
  };
  const words = (key: 'outsideBrowser' | 'judgement') => {
    const list = frontMatterList(parsed.data, key);
    return list.length ? list : DEFAULT_AUTOMATION_CRITERIA[key];
  };
  return {
    threshold: number('threshold'),
    regression: number('regression'),
    priority: number('priority'),
    screenplay: number('screenplay'),
    acceptance: number('acceptance'),
    clarified: number('clarified'),
    outsideBrowser: words('outsideBrowser'),
    judgement: words('judgement'),
  };
}

/** What a suggestion knows besides the case. */
export interface AutomationContext {
  /** The Jira type of the ticket, e.g. `Bug`. */
  ticketType?: string;
  /** Capabilities of the case's project that have `src/screenplay/<domain>/<capability>/`. */
  screenplay: Set<string>;
  /** The requirement review of the ticket ended with "No questions." */
  clarified: boolean;
}

/** The suggestion for one case: its points with the reasons, or why it stays manual. */
export interface AutomationSuggestion {
  id: string;
  score: number;
  reasons: string[];
  excluded?: string;
  suggested: boolean;
}

/**
 * The first word of `words` in `text`, case-insensitive: at a word start (`readab` finds "readability"), and a short
 * word of up to four letters only as a whole word (`TAN` does not find "tangible").
 */
function firstWord(text: string, words: string[]): string | undefined {
  return words.find((word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const end = word.length <= 4 ? '(?![\\p{L}])' : '';
    return new RegExp(`(^|[^\\p{L}])${escaped}${end}`, 'iu').test(text);
  });
}

/** Scores a case against the criteria; an exclusion beats every score. */
export function suggestAutomation(
  testCase: LibraryCase,
  context: AutomationContext,
  criteria: AutomationCriteria = DEFAULT_AUTOMATION_CRITERIA,
): AutomationSuggestion {
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(`${reason} +${points}`);
  };
  if (testCase.regression) {
    add(criteria.regression, 'regression');
  }
  if (testCase.priority === 'high' || testCase.priority === 'critical') {
    add(criteria.priority, `priority ${testCase.priority}`);
  }
  if (context.screenplay.has(testCase.capability)) {
    add(criteria.screenplay, `Screenplay blocks for ${testCase.capability}`);
  }
  if (testCase.tags.some((tag) => tag === '@regression' || tag === '@smoke')) {
    add(criteria.acceptance, 'runs in every acceptance');
  }
  if (context.clarified) {
    add(criteria.clarified, 'requirement without open questions');
  }

  const steps = [...testCase.preconditions, ...testCase.steps].join('\n');
  const outside = firstWord(steps, criteria.outsideBrowser);
  const judgement = firstWord([testCase.title, ...testCase.steps].join('\n'), criteria.judgement);
  const excluded =
    testCase.specs.length > 0
      ? 'already automated'
      : context.ticketType?.toLowerCase() === 'bug' && !testCase.regression
        ? 'only confirms a bug fix'
        : outside
          ? `needs something outside the browser ("${outside}")`
          : judgement
            ? `a judgement, not a check ("${judgement}")`
            : undefined;
  return {
    id: testCase.id,
    score,
    reasons,
    ...(excluded ? { excluded } : {}),
    suggested: !excluded && score >= criteria.threshold,
  };
}

/** Capabilities of a project with Screenplay building blocks (`src/screenplay/<domain>/<capability>/`). */
export function screenplayCapabilities(projectRoot: string): Set<string> {
  const folders = (dir: string): string[] => {
    try {
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  };
  const screenplay = path.join(projectRoot, 'src', 'screenplay');
  return new Set(folders(screenplay).flatMap((domain) => folders(path.join(screenplay, domain))));
}

/**
 * Whether the requirement is clarified: there is a review draft of the ticket or of one of its FA pages (ids as in
 * `target/requirements-review/<id>.md`), and every one of them says "No questions."
 */
export function reviewClarified(root: string, ids: string[]): boolean {
  const drafts = ids
    .map((id) => path.join(root, 'target', 'requirements-review', `${id}.md`))
    .filter((file) => fs.existsSync(file));
  return drafts.length > 0 && drafts.every((file) => /no questions\./i.test(fs.readFileSync(file, 'utf8')));
}

/** The page id of a Confluence link (`…?pageId=123`), else undefined. */
export function pageIdOf(url: string): string | undefined {
  return /[?&]pageId=(\d+)/.exec(url)?.[1];
}
