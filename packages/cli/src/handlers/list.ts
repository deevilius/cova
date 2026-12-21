import { writeTagsCache } from '@comdirect-qa/cova-engine/commands/completion.js';
import { printEnvironments, projectEnvironments } from '@comdirect-qa/cova-engine/commands/env.js';
import {
  overviewJson,
  printOverview,
  projectOverview,
  tagCounts,
} from '@comdirect-qa/cova-engine/commands/list.js';
import type { CommandHandler } from './context.js';

/** `cova list`: projects with stages, browsers, tags and tests – or the stage details with `--stages`. */
export const listCommand: CommandHandler = async ({ values, projects }) => {
  const selected = await projects(true, { all: true });
  if (values.stages || values.stage) {
    const summaries = (
      await Promise.all(selected.map((current) => projectEnvironments(current, values.stage)))
    ).flat();
    if (values.json) {
      console.log(JSON.stringify(summaries, null, 2));
    } else {
      printEnvironments(summaries);
    }
    return 0;
  }
  const overviews = await Promise.all(selected.map(projectOverview));
  for (const overview of overviews) {
    writeTagsCache(
      overview.project.root,
      tagCounts(overview.catalog.tests).map(([tag]) => tag),
    );
  }
  if (values.json) {
    console.log(JSON.stringify(overviews.map(overviewJson), null, 2));
  } else {
    overviews.forEach((overview) => printOverview(overview, { tests: values.tests }));
  }
  return 0;
};
