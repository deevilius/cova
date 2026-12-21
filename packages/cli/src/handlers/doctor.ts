import { doctor } from '@comdirect-qa/cova-engine/commands/doctor.js';
import { style } from '@comdirect-qa/cova-engine/ui/theme.js';
import type { CommandHandler } from './context.js';

/** `cova doctor`: checks the stages of the selected projects (and this machine with `--setup`). */
export const doctorCommand: CommandHandler = async ({ values, projects }) => {
  let problems = 0;
  const selected = await projects(true);
  for (const [index, current] of selected.entries()) {
    if (selected.length > 1) {
      console.log(
        `${index > 0 ? '\n' : ''}${style.accent('━━')} ${style.bold(current.name)} ${style.accent('━'.repeat(40))}\n`,
      );
    }
    const result = await doctor(current.root, values.stage, { setup: values.setup && index === 0 });
    problems += result.problems;
  }
  return problems > 0 ? 1 : 0;
};
