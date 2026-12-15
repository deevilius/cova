import fs from 'node:fs';
import path from 'node:path';

import { CliError, didYouMean } from './output.js';
import { CONFIG_FILE, findProjectRoot } from './project.js';

export interface Workspace {
  root: string;
  projects: ProjectInfo[];
}

export interface ProjectInfo {
  /** Folder name, e.g. `protrader`. */
  name: string;
  /** npm package name, e.g. `@comdirect-qa/cova-protrader`. */
  packageName?: string;
  description?: string;
  root: string;
}

/** The closest npm workspace root (package.json with "workspaces") and the COVA projects in it. */
export function findWorkspace(dir: string): Workspace | undefined {
  let current = path.resolve(dir);
  while (true) {
    const manifest = readJson(path.join(current, 'package.json'));
    if (manifest && Array.isArray(manifest.workspaces)) {
      return { root: current, projects: listProjects(current, manifest.workspaces as string[]) };
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

function listProjects(root: string, patterns: string[]): ProjectInfo[] {
  const directories = patterns.flatMap((pattern) => {
    if (pattern.endsWith('/*')) {
      const parent = path.join(root, pattern.slice(0, -2));
      return fs.existsSync(parent)
        ? fs
            .readdirSync(parent, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => path.join(parent, entry.name))
        : [];
    }
    return [path.join(root, pattern)];
  });

  return directories
    .filter((directory) => fs.existsSync(path.join(directory, CONFIG_FILE)))
    .map((directory) => {
      const manifest = readJson(path.join(directory, 'package.json'));
      return {
        name: path.basename(directory),
        packageName: typeof manifest?.name === 'string' ? manifest.name : undefined,
        description: typeof manifest?.description === 'string' ? manifest.description : undefined,
        root: directory,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface ProjectSelection {
  /** Projects selected by --dir, --project or the current directory. */
  projects: ProjectInfo[];
  /** Projects to choose from when nothing is selected yet (e.g. at the repository root). */
  candidates: ProjectInfo[];
}

/**
 * Resolves the projects a command works on:
 * `--dir` → that project; `--project a,b` → projects of the workspace by folder or package name;
 * otherwise the project containing the current directory; otherwise nothing, with the workspace's projects as candidates.
 */
export function selectProjects(cwd: string, options: { dir?: string; project?: string }): ProjectSelection {
  if (options.dir) {
    return { projects: [projectInfo(findProjectRoot(options.dir))], candidates: [] };
  }

  const workspace = findWorkspace(cwd);

  if (options.project) {
    if (!workspace) {
      throw new CliError('--project needs an npm workspace (package.json with "workspaces").');
    }
    const names = options.project
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
    const projects = names.includes('all')
      ? workspace.projects
      : names.map((name) => {
          const project = workspace.projects.find(
            (candidate) => candidate.name === name || candidate.packageName === name,
          );
          if (!project) {
            const known = workspace.projects.map((candidate) => candidate.name);
            throw new CliError(
              `Unknown project "${name}".${didYouMean(name, known)} Projects: ${known.join(', ')}, all`,
            );
          }
          return project;
        });
    return { projects, candidates: workspace.projects };
  }

  try {
    const root = findProjectRoot(cwd);
    return {
      projects: [workspace?.projects.find((project) => project.root === root) ?? projectInfo(root)],
      candidates: workspace?.projects ?? [],
    };
  } catch (error) {
    if (workspace && workspace.projects.length > 0) {
      return { projects: [], candidates: workspace.projects };
    }
    throw error;
  }
}

function projectInfo(root: string): ProjectInfo {
  const manifest = readJson(path.join(root, 'package.json'));
  return {
    name: path.basename(root),
    packageName: typeof manifest?.name === 'string' ? manifest.name : undefined,
    description: typeof manifest?.description === 'string' ? manifest.description : undefined,
    root,
  };
}

function readJson(file: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}
