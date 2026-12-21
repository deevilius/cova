import type { JiraIssue, RequirementPage } from '@comdirect-qa/cova-integrations';

import type { LibraryCase } from '../commands/library.js';

/** How far a ticket is along the lifecycle: its library cases, how many are in Octane, how many are automated. */
export interface TicketProgress {
  cases: number;
  inOctane: number;
  automated: number;
}

/**
 * A ticket of "My tickets" in COVA Studio: a Jira issue – usually a component requirement (KA) – with the business
 * requirement (FA) it comes from and its progress along the lifecycle.
 */
export interface MyTicket {
  key: string;
  summary: string;
  type?: string;
  status: string;
  done: boolean;
  url: string;
  fixVersions: string[];
  /** The epic of the ticket; its Confluence links are the FA. */
  epic?: string;
  /** The Confluence pages of the epic – empty for a ticket without FA, e.g. a bug fix. */
  requirements: RequirementPage[];
  progress: TicketProgress;
}

/** The progress of a ticket: library cases that name it in `jira`, not obsolete. */
export function ticketProgress(key: string, cases: LibraryCase[]): TicketProgress {
  const mine = cases.filter((testCase) => testCase.jira.includes(key) && testCase.status !== 'obsolete');
  return {
    cases: mine.length,
    inOctane: mine.filter((testCase) => Boolean(testCase.octane)).length,
    automated: mine.filter((testCase) => testCase.kind !== 'manual' && testCase.specs.length > 0).length,
  };
}

/** A Jira issue as a ticket of "My tickets". */
export function myTicket(issue: JiraIssue, requirements: RequirementPage[], cases: LibraryCase[]): MyTicket {
  return {
    key: issue.key,
    summary: issue.summary,
    ...(issue.type ? { type: issue.type } : {}),
    status: issue.status,
    done: issue.statusCategory === 'done',
    url: issue.url,
    fixVersions: issue.fixVersions,
    ...(issue.epic ? { epic: issue.epic } : {}),
    requirements,
    progress: ticketProgress(issue.key, cases),
  };
}
