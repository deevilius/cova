import { postJiraComment } from '@comdirect-qa/cova-engine/commands/jiraCheck.js';
import type { CommandHandler } from './context.js';

/** `cova jira comment <ticket> --file <md>`: posts a review comment on a ticket after you confirmed it. */
export const jiraCommand: CommandHandler = async ({ args, values, interactive }) =>
  postJiraComment(args[1] ?? '', values.file, { yes: values.yes, interactive });
