import { codegen } from '@comdirect-qa/cova-engine/commands/debug.js';
import type { CommandHandler } from './context.js';

/** `cova record`: Playwright codegen on a page of one stage. */
export const recordCommand: CommandHandler = async ({ args, values, project, firstStage, productionOk }) => {
  const current = await project();
  if (!(await productionOk([current.root], firstStage))) {
    return 0;
  }
  return codegen(current.root, { env: firstStage, path: args[0], browser: values.browsers });
};
