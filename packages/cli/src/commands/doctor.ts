import { type EnvironmentDefinition, listSecrets, selectEnvironments } from '@tyrell/core';

import { bold, CliError, dim, fail, ok, warn } from '../output';
import { loadDotenvFiles, loadEnvironments } from '../project';

export interface DoctorResult {
  problems: number;
  warnings: number;
}

/**
 * `tyrell doctor` – validates all environment definitions and checks that the secrets of the selected
 * environments are available (from the shell, CI or .env files).
 */
export async function doctor(root: string, selector?: string): Promise<DoctorResult> {
  let problems = 0;
  let warnings = 0;

  console.log(bold('Runtime'));
  const major = Number(process.versions.node.split('.')[0]);
  if ([22, 24].includes(major)) {
    ok(`Node.js ${process.versions.node}`);
  } else {
    warn(`Node.js ${process.versions.node} – Serenity/JS supports Node.js 22 and 24`);
    warnings++;
  }

  console.log(bold('\nEnvironments'));
  let environments: EnvironmentDefinition[];
  try {
    environments = await loadEnvironments(root);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    return { problems: problems + 1, warnings };
  }

  let selected: EnvironmentDefinition[];
  try {
    selected = selectEnvironments(environments, selector ?? 'all');
  } catch (error) {
    throw new CliError(error instanceof Error ? error.message : String(error));
  }
  loadDotenvFiles(
    root,
    selected.map((environment) => environment.name),
  );

  for (const environment of selected) {
    console.log(
      `\n${bold(environment.name)}${environment.description ? dim(` – ${environment.description}`) : ''}`,
    );
    console.log(dim(`  web ${environment.baseUrl}`));
    console.log(dim(`  api ${environment.apiUrl ?? environment.baseUrl}`));

    const databases = Object.entries(environment.databases);
    for (const [alias, database] of databases) {
      console.log(dim(`  db  ${alias}${database.readOnly ? ' (read-only)' : ''}`));
    }
    if (environment.excludeTags.length > 0) {
      console.log(dim(`  excludes ${environment.excludeTags.join(', ')}`));
    }

    const secrets = listSecrets(environment);
    if (secrets.length === 0) {
      ok('no secrets required', 2);
    }
    for (const secret of secrets) {
      const present = Boolean(process.env[secret.variable]);
      if (present) {
        ok(`${secret.variable} ${dim(`(${secret.path})`)}`, 2);
      } else if (secret.optional) {
        warn(`${secret.variable} not set, optional ${dim(`(${secret.path})`)}`, 2);
        warnings++;
      } else {
        fail(`${secret.variable} not set ${dim(`(${secret.path})`)}`, 2);
        problems++;
      }
    }
  }

  console.log('');
  if (problems > 0) {
    fail(`${problems} problem(s) found. Missing secrets: set them in CI or in .env.<environment>.`);
  } else {
    ok(`All set${warnings > 0 ? `, ${warnings} warning(s)` : ''}`);
  }

  return { problems, warnings };
}
