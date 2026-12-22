import { finishRelease } from '@comdirect-qa/cova-engine/commands/releaseTags.js';
import { bold, info, ok, warn } from '@comdirect-qa/cova-engine/output.js';
import type { CommandHandler } from './context.js';

/**
 * `cova release finish`: after a release of the bank, removes `@next` from the specs of the selected projects and lists
 * the `@outgoing` tests. A person deletes those; everything goes into review as a pull request.
 */
export const releaseCommand: CommandHandler = async ({ values, projects }) => {
  const dryRun = Boolean(values['dry-run']);
  let released = 0;
  let outgoing = 0;
  for (const project of await projects(true, { all: true })) {
    const finished = finishRelease(project.root, { dryRun });
    released += finished.released.length;
    outgoing += finished.outgoing.length;
    info(bold(project.name));
    for (const test of finished.released) {
      ok(`${test.file}:${test.line} ${test.title} – @next ${dryRun ? 'would be removed' : 'removed'}`, 2);
    }
    for (const test of finished.outgoing) {
      warn(`${test.file}:${test.line} ${test.title} – @outgoing, please delete`, 2);
    }
    for (const { file, line } of finished.leftovers) {
      warn(`${file}:${line} – @next outside of a tag option, please change by hand`, 2);
    }
    if (finished.released.length + finished.outgoing.length + finished.leftovers.length === 0) {
      ok('no release tags', 2);
    }
  }
  if (released + outgoing > 0) {
    info(
      dryRun
        ? '--dry-run: nothing written.'
        : 'Delete the @outgoing tests, then open a pull request with the changes.',
    );
  }
  return 0;
};
