import type { JiraIssue, RequirementPage } from '@comdirect-qa/cova-integrations';

import type { LibraryCase } from '../commands/library.js';

/** How far a ticket is along the lifecycle: its library cases, how many are in Octane, how many are automated. */
export interface TicketProgress {
  cases: number;
  /** Cases nobody has reviewed yet. */
  drafts: number;
  inOctane: number;
  /** How many of the cases belong in Octane – not those of a project without Octane. */
  forOctane: number;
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

/** A library case and whether its project uses Octane. */
export type TicketCase = LibraryCase & { usesOctane: boolean };

/** The progress of a ticket: library cases that name it in `jira`, not obsolete. */
export function ticketProgress(key: string, cases: TicketCase[]): TicketProgress {
  const mine = cases.filter((testCase) => testCase.jira.includes(key) && testCase.status !== 'obsolete');
  return {
    cases: mine.length,
    drafts: mine.filter((testCase) => testCase.status === 'draft').length,
    inOctane: mine.filter((testCase) => testCase.usesOctane && Boolean(testCase.octane)).length,
    forOctane: mine.filter((testCase) => testCase.usesOctane).length,
    automated: mine.filter((testCase) => testCase.kind !== 'manual' && testCase.specs.length > 0).length,
  };
}

/** A Jira issue as a ticket of "My tickets". */
export function myTicket(issue: JiraIssue, requirements: RequirementPage[], cases: TicketCase[]): MyTicket {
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
