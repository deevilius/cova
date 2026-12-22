/** What a Jira key looks like – the one place for the CLI, the test library and COVA Studio. */

const PROJECT = '[A-Z][A-Z0-9_]{0,19}';
const TICKET = `${PROJECT}-\\d{1,9}`;

const JIRA_PROJECT = new RegExp(`^${PROJECT}$`);
const JIRA_KEY = new RegExp(`^${TICKET}$`);
const BROWSE_LINK = new RegExp(`/browse/(${TICKET})(?:[?#/]|$)`);

/** Whether `text` is the key of a Jira project, e.g. `SHOP`. */
export const isJiraProject = (text: string): boolean => JIRA_PROJECT.test(text);

/** Whether `text` is the key of a Jira ticket, e.g. `SHOP-123`. */
export const isJiraKey = (text: string): boolean => JIRA_KEY.test(text);

/**
 * The Jira key of an input – `SHOP-123` or a browse link `…/browse/SHOP-123` – or undefined for anything else
 * (e.g. a Confluence page).
 */
export function jiraKeyOf(input: string): string | undefined {
  const text = input.trim();
  return isJiraKey(text) ? text : BROWSE_LINK.exec(text)?.[1];
}
