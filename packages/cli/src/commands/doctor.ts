import {
  type EnvironmentDefinition,
  listPlaintextValues,
  listSecrets,
  selectEnvironments,
} from '@comdirect-qa/voight-core';

import { bold, CliError, dim, fail, ok, warn } from '../output';
import { box, heading, style, symbols } from '../ui/theme';
import { loadDotenvFiles, loadEnvironments } from '../project';
import { gatherWorkstationFacts, printChecks, workstationChecks } from './setup';

export interface DoctorResult {
  problems: number;
  warnings: number;
}

/**
 * `voight doctor` – validates all environment definitions and checks that the secrets of the selected
 * environments are available (from the shell, CI or .env files).
 */
export async function doctor(
  root: string,
  selector?: string,
  options: { setup?: boolean } = {},
): Promise<DoctorResult> {
  let problems = 0;
  let warnings = 0;
  const helpTopics = new Set<string>();

  if (options.setup) {
    const result = printChecks('Workstation', workstationChecks(gatherWorkstationFacts(root)));
    problems += result.problems;
    warnings += result.warnings;
    console.log('');
  }

  if (!options.setup) {
    console.log(heading('Runtime'));
    const major = Number(process.versions.node.split('.')[0]);
    if ([22, 24].includes(major)) {
      ok(`Node.js ${process.versions.node}`);
    } else {
      warn(`Node.js ${process.versions.node} – Serenity/JS supports Node.js 22 and 24`);
      warnings++;
    }
    console.log('');
  }

  console.log(heading('Environments'));
  let environments: EnvironmentDefinition[];
  try {
    environments = await loadEnvironments(root);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
    console.log(dim(`    Help: ${style.secondary('voight docs environments')}`));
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
      `\n  ${style.accent('▸')} ${bold(environment.name)}${environment.description ? dim(` · ${environment.description}`) : ''}`,
    );
    const facts: Array<[string, string]> = [
      ['web', environment.baseUrl],
      ['api', environment.apiUrl ?? environment.baseUrl],
      ...Object.entries(environment.databases).map(
        ([alias, database]) =>
          ['db', `${alias}${database.readOnly ? ' (read-only)' : ''}`] as [string, string],
      ),
      ...(environment.production
        ? [['guard', 'production (read-only databases, onlyTags required)'] as [string, string]]
        : []),
      ...(environment.onlyTags.length > 0
        ? [['only', environment.onlyTags.join(', ')] as [string, string]]
        : []),
      ...(environment.excludeTags.length > 0
        ? [['excludes', environment.excludeTags.join(', ')] as [string, string]]
        : []),
    ];
    for (const [label, value] of facts) {
      console.log(`    ${dim(label.padEnd(8))} ${value}`);
    }

    for (const placeholder of findPlaceholders(environment)) {
      fail(`${placeholder} is a placeholder – replace it with the real address`, 4);
      problems++;
      helpTopics.add('environments');
    }

    for (const usage of listPlaintextValues(environment)) {
      warn(`${usage.path} is stored in plain text ${dim(`(${usage.reason})`)}`, 4);
      warnings++;
    }

    const secrets = listSecrets(environment);
    if (secrets.length === 0) {
      ok('no secrets required', 4);
    }
    for (const secret of secrets) {
      const present = Boolean(process.env[secret.variable]);
      if (present) {
        ok(`${secret.variable} ${dim(`(${secret.path})`)}`, 4);
      } else if (secret.optional) {
        warn(`${secret.variable} not set, optional ${dim(`(${secret.path})`)}`, 4);
        warnings++;
      } else {
        fail(`${secret.variable} not set ${dim(`(${secret.path})`)}`, 4);
        problems++;
        helpTopics.add('secrets');
      }
    }
  }

  console.log('');
  const verdict =
    problems > 0
      ? [
          style.red(`${symbols.fail} ${problems} problem${problems === 1 ? '' : 's'}`) +
            (warnings > 0
              ? style.yellow(`  ${symbols.warn} ${warnings} warning${warnings === 1 ? '' : 's'}`)
              : ''),
          dim('Replace placeholders; set missing secrets in Jenkins or in .env.<stage>.'),
          dim(
            `Help: ${[...(helpTopics.size > 0 ? helpTopics : ['environments'])].map((topic) => style.secondary(`voight docs ${topic}`)).join('  ·  ')}`,
          ),
        ]
      : [
          style.green(`${symbols.ok} All set`) +
            (warnings > 0
              ? style.yellow(`  ${symbols.warn} ${warnings} warning${warnings === 1 ? '' : 's'}`)
              : ''),
        ];
  console.log(box(verdict, { title: 'Doctor', color: problems > 0 ? style.red : style.green }));

  return { problems, warnings };
}

const PLACEHOLDER = /(\.invalid(?=[:/]|$)|placeholder|<[^>]+>)/i;

/** Addresses of the environment that are still placeholders (e.g. `https://web.int.placeholder.invalid/`). */
export function findPlaceholders(environment: EnvironmentDefinition): string[] {
  const candidates: Array<[string, unknown]> = [
    ['baseUrl', environment.baseUrl],
    ['apiUrl', environment.apiUrl],
    ...Object.entries(environment.databases).map(
      ([alias, database]) =>
        [`databases.${alias}.connectString`, database.connectString] as [string, unknown],
    ),
  ];
  return candidates
    .filter(([, value]) => typeof value === 'string' && PLACEHOLDER.test(value))
    .map(([key, value]) => `${key} (${String(value)})`);
}
