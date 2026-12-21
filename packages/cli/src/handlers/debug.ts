import { debug } from '@comdirect-qa/cova-engine/commands/debug.js';
import type { CommandHandler } from './context.js';

/** `cova debug`: one project, one stage, headed browser and Playwright Inspector. */
export const debugCommand: CommandHandler = async ({ args, values, project, firstStage, productionOk }) => {
  const current = await project();
  if (!(await productionOk([current.root], firstStage))) {
    return 0;
  }
  return debug(current.root, {
    env: firstStage,
    browsers: values.browsers,
    target: args[0],
    tags: values.tag,
  });
};
