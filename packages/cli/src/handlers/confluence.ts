import {
  postComment,
  printComments,
  printPage,
  testConnection,
} from '@comdirect-qa/cova-engine/commands/confluence.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import type { CommandHandler } from './context.js';

/** `cova confluence`: tests the connection, reads pages and comments, posts a comment. */
export const confluenceCommand: CommandHandler = async ({ subcommand: what, args, values, interactive }) => {
  const page = args[1];
  if (what === 'test') {
    return testConnection();
  }
  if (!page) {
    throw new CliError(
      `Usage: cova confluence ${what} <page url|id>${what === 'comment' ? ' --file <md>' : ''}`,
      2,
    );
  }
  if (what === 'page') {
    return printPage(page, { json: values.json });
  }
  if (what === 'comments') {
    return printComments(page, { json: values.json });
  }
  return postComment(page, values.file, { yes: values.yes, interactive });
};
