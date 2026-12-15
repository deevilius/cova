import { ui } from '../commands/debug';
import type { CommandHandler } from './context';

/** `cova ui`: Playwright UI mode for one project. */
export const uiCommand: CommandHandler = async ({ values, project, productionOk }) => {
  const current = await project();
  if (!(await productionOk([current.root], values.stage))) {
    return 0;
  }
  return ui(current.root, { env: values.stage, browsers: values.browsers });
};
