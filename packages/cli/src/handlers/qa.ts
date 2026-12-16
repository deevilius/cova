import { checkQa, writeIndex } from '../commands/qa.js';
import { fail, ok, warn } from '../output.js';
import { loadEnvironments } from '../project.js';
import type { CommandHandler } from './context.js';

/** `cova qa check|index`: the test artefacts in `qa/` of the selected projects (docs/decisions/0002). */
export const qaCommand: CommandHandler = async ({ subcommand: what, projects }) => {
  let errors = 0;
  for (const project of await projects(true, { all: true })) {
    const stages = (await loadEnvironments(project.root)).map((environment) => environment.name);
    if (what === 'index') {
      const changed = writeIndex(project.root, project.name, { stages });
      ok(`${project.name}: qa/README.md ${changed ? 'written' : 'up to date'}`);
      continue;
    }
    const problems = checkQa(project.root, project.name, { stages });
    if (problems.length === 0) {
      ok(`${project.name}: qa/ ok`);
    }
    for (const problem of problems) {
      const text = `${project.name}/${problem.file}: ${problem.message}`;
      if (problem.level === 'error') {
        errors++;
        fail(text);
      } else {
        warn(text);
      }
    }
  }
  return errors > 0 ? 1 : 0;
};
