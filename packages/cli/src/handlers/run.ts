import { projectOverview } from '@comdirect-qa/cova-engine/commands/list.js';
import type { RunOptions } from '@comdirect-qa/cova-engine/commands/run.js';
import { domainNames, fitDomains } from '@comdirect-qa/cova-engine/domains.js';
import { CliError, info } from '@comdirect-qa/cova-engine/output.js';
import { exitCodeOf, runProjects } from '@comdirect-qa/cova-engine/runProjects.js';
import { formatPreview, previewRun } from '@comdirect-qa/cova-engine/ui/preview.js';
import { style } from '@comdirect-qa/cova-engine/ui/theme.js';
import type { CommandHandler } from './context.js';

/** `cova run`: runs the tests of the selected projects (or only shows them with `--dry-run`). */
export const runCommand: CommandHandler = async ({ values, extraArgs, projects, productionOk }) => {
  const domains = domainNames(values.domain);
  if (domains.length > 0 && extraArgs.some((arg) => arg.includes('.spec.ts'))) {
    throw new CliError('Use either --domain or spec files after --, not both.');
  }
  if (values.quarantined && (values.tag?.length || values['last-failed'])) {
    throw new CliError('--quarantined runs all tests in quarantine; leave out --tag and --last-failed.');
  }
  const { projects: selected, skipped } = fitDomains(await projects(true), domains);
  for (const project of skipped) {
    info(`${project.name} has no tests of ${domains.join(', ')} – skipped.`);
  }
  if (selected.length === 0) {
    return 0;
  }
  const options: RunOptions = {
    env: values.stage,
    browsers: values.browsers,
    tags: values.tag,
    excludeTags: values['exclude-tag'],
    domains,
    lastFailed: values['last-failed'],
    quarantined: values.quarantined,
    extraArgs,
  };
  if (values['dry-run']) {
    const rows = previewRun(await Promise.all(selected.map(projectOverview)), options);
    console.log(formatPreview(rows, options).join('\n'));
    console.log(style.dim('  dry run – nothing started'));
    return 0;
  }
  if (
    !(await productionOk(
      selected.map((current) => current.root),
      values.stage,
    ))
  ) {
    return 0;
  }
  return exitCodeOf(await runProjects(selected, options));
};
