import path from 'node:path';

import { heading, style } from '../ui/theme.js';
import type { ProjectInfo } from '../workspace.js';
import { projectOverview, type TestCase } from './list.js';

/** The tests whose file or title contain every word and that carry every tag, grouped by file. */
export function findTests(
  tests: TestCase[],
  words: string[],
  tags: string[] = [],
): Array<[string, TestCase[]]> {
  const wanted = words.map((word) => word.toLowerCase());
  const groups = new Map<string, TestCase[]>();
  for (const test of tests) {
    const text = `${test.file} ${test.title}`.toLowerCase();
    if (wanted.every((word) => text.includes(word)) && tags.every((tag) => test.tags.includes(tag))) {
      groups.set(test.file, [...(groups.get(test.file) ?? []), test]);
    }
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}

/**
 * `cova browse [words…]`: the tests of the projects that match, each with the location to run it – the test
 * explorer of COVA Studio (`cova app`) does the same with run and debug buttons.
 */
export async function browseTests(
  projects: ProjectInfo[],
  words: string[],
  tags: string[] = [],
): Promise<number> {
  let found = 0;
  for (const project of projects) {
    const overview = await projectOverview(project);
    const groups = findTests(overview.catalog.tests, words, tags);
    if (groups.length === 0) {
      continue;
    }
    const where = path.relative(process.cwd(), project.root) || '.';
    console.log(`${heading(project.name)} ${style.dim(where)}`);
    for (const [file, tests] of groups) {
      console.log(`  ${style.secondary(`spec/${file}`)}`);
      for (const test of tests) {
        found++;
        const tagText = test.tags.length ? ` ${style.dim(test.tags.join(' '))}` : '';
        console.log(`    ${style.dim(`:${test.line}`.padEnd(6))}${test.title}${tagText}`);
      }
    }
    const [firstFile, firstTests] = groups[0]!;
    console.log(
      style.dim(
        `  run one: cova run -p ${project.name} -s <stage> -- spec/${firstFile}:${firstTests[0]!.line}\n`,
      ),
    );
  }
  if (found === 0) {
    console.log(`No test matches${words.length ? ` "${words.join(' ')}"` : ''}.`);
  }
  console.log(
    style.dim(
      `Run and debug them with a click: COVA Studio (${style.secondary('cova app')}) → Test explorer.`,
    ),
  );
  return 0;
}
