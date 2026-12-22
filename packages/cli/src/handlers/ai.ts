import { runAuditCheck } from '@comdirect-qa/cova-engine/ai/audit.js';
import { agentByName, runAgent } from '@comdirect-qa/cova-engine/commands/agent.js';
import { runAiCommits } from '@comdirect-qa/cova-engine/commands/aiCommits.js';
import { runCheck } from '@comdirect-qa/cova-engine/commands/check.js';
import { runJiraCheck } from '@comdirect-qa/cova-engine/commands/jiraCheck.js';
import { jiraKeyOf } from '@comdirect-qa/cova-engine/quality/jiraKeys.js';
import { actions } from '../interactive.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import { findWorkspace } from '@comdirect-qa/cova-engine/workspace.js';
import type { CommandHandler } from './context.js';

/** `cova ai`: runs an AI agent (chat inside cova on the Copilot SDK, or handed over to Copilot CLI) or the requirement check; without one, the menu's wizard. */
export const aiCommand: CommandHandler = async ({
  subcommand,
  args,
  values,
  interactive,
  selection,
  project,
}) => {
  if (!subcommand) {
    return actions.agent(selection());
  }
  const input = args.slice(1).join(' ');
  const agent = agentByName(subcommand);
  if (values.maintain && (!agent || agent === 'analyst')) {
    throw new CliError(
      '--maintain applies to the chats with an agent: plan, write, heal, review, explore.',
      2,
    );
  }
  if (subcommand === 'commits') {
    return runAiCommits(findWorkspace(process.cwd())?.root ?? process.cwd(), input || undefined, {
      strict: values.strict,
    });
  }
  if (subcommand === 'audit') {
    return runAuditCheck(findWorkspace(process.cwd())?.root ?? process.cwd(), input || undefined);
  }
  if (!agent) {
    throw new CliError(`Unknown agent "${subcommand}".`, 2);
  }
  if (agent === 'analyst') {
    const ticket = jiraKeyOf(input);
    return ticket
      ? runJiraCheck(ticket, { print: values.print, yes: values.yes, interactive })
      : runCheck(input, { print: values.print, yes: values.yes, interactive });
  }
  if (values.yes) {
    throw new CliError(`--yes only applies to "cova ai check".`, 2);
  }
  // the reviewer needs no project; the others ask for one when it is not clear
  const current = selection();
  const chosen =
    agent === 'reviewer'
      ? current.projects.length === 1
        ? current.projects[0]
        : undefined
      : current.projects.length > 0 || current.candidates.length === 1 || interactive
        ? await project()
        : undefined;
  if ([values.print, values.handover, values.maintain].filter(Boolean).length > 1) {
    throw new CliError('Use only one of --print, --handover and --maintain.', 2);
  }
  return runAgent(
    agent,
    { project: chosen, input },
    { print: values.print, handover: values.handover, maintain: values.maintain },
  );
};
