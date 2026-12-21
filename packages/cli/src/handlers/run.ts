import { projectOverview } from '@comdirect-qa/cova-engine/commands/list.js';
import type { RunOptions } from '@comdirect-qa/cova-engine/commands/run.js';
import { exitCodeOf, runProjects } from '@comdirect-qa/cova-engine/runProjects.js';
import { formatPreview, previewRun } from '@comdirect-qa/cova-engine/ui/preview.js';
import { style } from '@comdirect-qa/cova-engine/ui/theme.js';
import type { CommandHandler } from './context.js';

/** `cova run`: runs the tests of the selected projects (or only shows them with `--dry-run`). */
export const runCommand: CommandHandler = async ({ values, extraArgs, projects, productionOk }) => {
  const selected = await projects(true);
  const options: RunOptions = {
    env: values.stage,
    browsers: values.browsers,
    tags: values.tag,
    excludeTags: values['exclude-tag'],
    lastFailed: values['last-failed'],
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
