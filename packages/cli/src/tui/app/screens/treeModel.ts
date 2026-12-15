import type { ProjectOverview, TestCase } from '../../../commands/list.js';
import type { ProjectInfo } from '../../../workspace.js';

/** A line of the project tree. */
export type TreeNode =
  | {
      kind: 'project';
      id: string;
      depth: 0;
      project: ProjectInfo;
      overview?: ProjectOverview;
      loading: boolean;
    }
  | { kind: 'stages'; id: string; depth: 1; project: ProjectInfo; overview: ProjectOverview }
  | { kind: 'file'; id: string; depth: 1; project: ProjectInfo; file: string; tests: TestCase[] }
  | { kind: 'test'; id: string; depth: 2; project: ProjectInfo; test: TestCase };

/** The files of a project with their tests, in the order Playwright lists them. */
export function filesOf(tests: TestCase[]): Array<[string, TestCase[]]> {
  const files = new Map<string, TestCase[]>();
  for (const test of tests) {
    files.set(test.file, [...(files.get(test.file) ?? []), test]);
  }
  return [...files];
}

/** The visible lines: projects, and under expanded ones their stages, files and (expanded) tests. */
export function visibleNodes(
  projects: ProjectInfo[],
  overviews: Record<string, ProjectOverview>,
  expanded: ReadonlySet<string>,
  loading: ReadonlySet<string>,
): TreeNode[] {
  return projects.flatMap((project): TreeNode[] => {
    const overview = overviews[project.name];
    const id = `p:${project.name}`;
    const node: TreeNode = {
      kind: 'project',
      id,
      depth: 0,
      project,
      overview,
      loading: loading.has(project.name),
    };
    if (!expanded.has(id) || !overview) {
      return [node];
    }
    return [
      node,
      { kind: 'stages', id: `s:${project.name}`, depth: 1, project, overview },
      ...filesOf(overview.catalog.tests).flatMap(([file, tests]): TreeNode[] => {
        const fileId = `f:${project.name}:${file}`;
        const fileNode: TreeNode = { kind: 'file', id: fileId, depth: 1, project, file, tests };
        return expanded.has(fileId)
          ? [
              fileNode,
              ...tests.map((test): TreeNode => ({
                kind: 'test',
                id: `t:${project.name}:${test.file}:${test.line}`,
                depth: 2,
                project,
                test,
              })),
            ]
          : [fileNode];
      }),
    ];
  });
}

/** The node a ← goes to: the parent of a test or file. */
export function parentIndex(nodes: TreeNode[], index: number): number {
  const node = nodes[index];
  if (!node || node.depth === 0) {
    return index;
  }
  for (let candidate = index - 1; candidate >= 0; candidate--) {
    if (nodes[candidate]!.depth < node.depth) {
      return candidate;
    }
  }
  return index;
}

/** Playwright arguments that run a node: a file, a test (`file:line`), or nothing for a whole project. */
export function nodeArgs(node: TreeNode): string[] {
  return node.kind === 'file'
    ? [node.file]
    : node.kind === 'test'
      ? [`${node.test.file}:${node.test.line}`]
      : [];
}
