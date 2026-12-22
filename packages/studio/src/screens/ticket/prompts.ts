import type { TicketDetail } from '../../api';

/** Longest Jira description that goes into the prompt; the agent can ask for the rest. */
const DESCRIPTION_LIMIT = 12_000;

/** What the planner gets to write the cases of a ticket from: the ticket, its FA and its description. */
export function designSource(detail: TicketDetail): string {
  const { ticket } = detail;
  const description = detail.description.trim();
  return [
    `Jira ticket ${ticket.key}: ${ticket.summary} (${ticket.url})`,
    ...detail.ticket.requirements.map((page) => `Business requirement (Confluence): ${page.url}`),
    ...(description
      ? [
          '',
          'Description of the ticket (Jira markup):',
          description.length > DESCRIPTION_LIMIT
            ? `${description.slice(0, DESCRIPTION_LIMIT)}\n[…cut]`
            : description,
        ]
      : []),
  ].join('\n');
}

/** What the planner gets to automate the chosen cases of a ticket. */
export function automationRequest(detail: TicketDetail, ids: string[]): string {
  const chosen = detail.cases.filter((testCase) => ids.includes(testCase.id));
  return [
    `Automate these library cases of ticket ${detail.ticket.key} ("${detail.ticket.summary}"):`,
    ...chosen.map(
      (testCase) => `- ${testCase.id} ${testCase.title} – projects/${testCase.project}/${testCase.file}`,
    ),
    '',
    "Plan one spec per behaviour, reuse the Screenplay blocks of the capability, link every test to its case with testCase('<id>'),",
    'and add each spec to "specs" of its case.',
  ].join('\n');
}
