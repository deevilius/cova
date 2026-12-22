import { environmentNames } from '@comdirect-qa/cova-core/config';
import type { QaProblem } from '@comdirect-qa/cova-engine/commands/frontMatter.js';
import { scanLibrary } from '@comdirect-qa/cova-engine/commands/library.js';
import { checkQa, writeIndex } from '@comdirect-qa/cova-engine/commands/qa.js';
import { renderRules, rulesInfo } from '@comdirect-qa/cova-engine/commands/rules.js';
import { fail, ok, warn } from '@comdirect-qa/cova-engine/output.js';
import { loadEnvironments } from '@comdirect-qa/cova-engine/project.js';
import { scanReleases } from '@comdirect-qa/cova-engine/quality/release.js';
import { findWorkspace, type ProjectInfo } from '@comdirect-qa/cova-engine/workspace.js';
import type { CommandHandler } from './context.js';

/**
 * The release files of the workspace (`qa/releases/*.yml`, docs/guide/releases.md): readable, named after their
 * version, and every case of a scope in the library of a project.
 */
export function checkReleases(root: string, projects: ProjectInfo[]): QaProblem[] {
  const { releases, problems } = scanReleases(root);
  if (releases.length === 0) {
    return problems;
  }
  const known = new Set(
    projects.flatMap((project) =>
      scanLibrary(project.root, project.name).cases.map((testCase) => testCase.id),
    ),
  );
  for (const release of releases) {
    const missing = release.cases.filter((id) => !known.has(id));
    if (missing.length) {
      problems.push({
        level: 'error',
        file: release.file,
        message: `cases not in any test library: ${missing.join(', ')}`,
      });
    }
  }
  return problems;
}

/**
 * `cova qa check|index`: the test artefacts in `qa/` of the selected projects (docs/decisions/0002);
 * `cova qa rules`: the rules they are checked with (docs/guide/rules.md).
 */
export const qaCommand: CommandHandler = async ({ subcommand: what, projects, values }) => {
  let errors = 0;
  const selected = await projects(true, { all: true });
  if (what === 'rules') {
    const infos = selected.map((project) => rulesInfo(project));
    console.log(values.json ? JSON.stringify(infos, null, 2) : infos.map(renderRules).join('\n\n'));
    return 0;
  }
  const report = (prefix: string, problems: QaProblem[]) => {
    for (const problem of problems) {
      const text = `${prefix}${problem.file}: ${problem.message}${problem.rule ? ` (${problem.rule})` : ''}`;
      if (problem.level === 'error') {
        errors++;
        fail(text);
      } else {
        warn(text);
      }
    }
  };
  for (const project of selected) {
    const stages = environmentNames(await loadEnvironments(project.root));
    if (what === 'index') {
      const changed = writeIndex(project.root, project.name, { stages });
      ok(`${project.name}: qa/README.md ${changed ? 'written' : 'up to date'}`);
      continue;
    }
    const problems = checkQa(project.root, project.name, { stages });
    if (problems.length === 0) {
      ok(`${project.name}: qa/ ok`);
    }
    report(`${project.name}/`, problems);
  }
  const workspace = what === 'index' ? undefined : findWorkspace(selected[0]?.root ?? process.cwd());
  if (workspace) {
    const problems = checkReleases(workspace.root, workspace.projects);
    if (problems.length === 0 && scanReleases(workspace.root).releases.length) {
      ok('qa/releases ok');
    }
    report('', problems);
  }
  return errors > 0 ? 1 : 0;
};
