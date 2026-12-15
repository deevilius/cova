import path from 'node:path';

import { collectReports, report } from '../commands/report';
import { chooseStageReport } from '../interactive';
import { style } from '../ui/theme';
import type { CommandHandler } from './context';

/** `cova report`: opens the report of the last run, or collects all reports with `--collect`. */
export const reportCommand: CommandHandler = async ({ values, interactive, projects, project }) => {
  if (values.collect) {
    const collected = collectReports(await projects(true, { all: true }), values.collect);
    console.log(
      `${style.green('✔')} ${collected.length} report(s) collected – overview: ${style.secondary(path.join(values.collect, 'index.html'))}`,
    );
    return 0;
  }
  return report((await project()).root, {
    playwright: values.playwright,
    env: values.stage,
    chooseStage: interactive ? chooseStageReport : undefined,
  });
};
