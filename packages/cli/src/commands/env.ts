import { type EnvironmentDefinition, selectEnvironments } from '@comdirect-qa/voight-core';

import { CliError } from '../output';
import { loadEnvironments } from '../project';
import { heading, style, table } from '../ui/theme';
import type { ProjectInfo } from '../workspace';
import { findPlaceholders } from './doctor';

/**
 * What `voight env` shows of an environment: addresses, role names and tag filters.
 * Deliberately no credentials, headers, databases or vars – nothing that may hold a secret.
 */
export interface EnvironmentSummary {
  project: string;
  name: string;
  description?: string;
  /** The first environment of the project, used when no `--env` is given. */
  default: boolean;
  baseUrl: string;
  /** `apiUrl` if defined, otherwise `baseUrl` – the address API tests use. */
  apiUrl: string;
  /** Names of the credential sets (`LogIn.as(role)`, `Environment.username(role)`), never their values. */
  roles: string[];
  onlyTags: string[];
  excludeTags: string[];
  production: boolean;
  /** `baseUrl` / `apiUrl` is still a placeholder address (see `voight doctor`). */
  placeholder: boolean;
}

export function environmentSummary(
  project: string,
  environment: EnvironmentDefinition,
  isDefault: boolean,
): EnvironmentSummary {
  return {
    project,
    name: environment.name,
    ...(environment.description ? { description: environment.description } : {}),
    default: isDefault,
    baseUrl: environment.baseUrl,
    apiUrl: environment.apiUrl ?? environment.baseUrl,
    roles: Object.keys(environment.credentials ?? {}),
    onlyTags: [...(environment.onlyTags ?? [])],
    excludeTags: [...(environment.excludeTags ?? [])],
    production: environment.production ?? false,
    placeholder: findPlaceholders(environment).some((entry) => /^(baseUrl|apiUrl) /.test(entry)),
  };
}

/** The environments of a project matching `selector` (comma-separated names or `all`; default: all). */
export function summarizeEnvironments(
  project: string,
  environments: EnvironmentDefinition[],
  selector?: string,
): EnvironmentSummary[] {
  let selected: EnvironmentDefinition[];
  try {
    selected = selectEnvironments(environments, selector ?? 'all');
  } catch (error) {
    throw new CliError(`${project}: ${(error as Error).message}`);
  }
  return selected.map((environment) =>
    environmentSummary(project, environment, environment.name === environments[0]?.name),
  );
}

export async function projectEnvironments(
  project: ProjectInfo,
  selector?: string,
): Promise<EnvironmentSummary[]> {
  return summarizeEnvironments(project.name, await loadEnvironments(project.root), selector);
}

/** `voight env` without `--json`: one table per project. */
export function printEnvironments(summaries: EnvironmentSummary[]): void {
  const projects = [...new Set(summaries.map((summary) => summary.project))];
  for (const project of projects) {
    console.log(`\n  ${heading(project)}`);
    console.log(
      table(
        [
          { header: 'env' },
          { header: 'base URL' },
          { header: 'API URL' },
          { header: 'roles' },
          { header: 'tags' },
        ],
        summaries
          .filter((summary) => summary.project === project)
          .map((summary) => [
            `${summary.placeholder ? style.yellow(summary.name) : style.green(summary.name)}${summary.default ? style.dim(' (default)') : ''}${summary.production ? style.red(' prod') : ''}`,
            summary.baseUrl,
            summary.apiUrl === summary.baseUrl ? style.dim('= base URL') : summary.apiUrl,
            summary.roles.join(', ') || style.dim('–'),
            style.dim(
              [
                ...(summary.onlyTags.length > 0 ? [`only ${summary.onlyTags.join(',')}`] : []),
                ...(summary.excludeTags.length > 0 ? [`not ${summary.excludeTags.join(',')}`] : []),
              ].join('  ') || '–',
            ),
          ]),
        { indent: 4 },
      ),
    );
  }
  console.log('');
}
