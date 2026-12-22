import { type EnvironmentDefinition, listPlaintextValues, listSecrets } from '@comdirect-qa/cova-core';

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { isAutoApproved, loadAutoApproveRules } from '../ai/autoApprove.js';
import { bold, dim, fail, ok, warn } from '../output.js';
import { findWorkspace } from '../workspace.js';
import { box, heading, style, symbols, voice } from '../ui/theme.js';
import { loadDotenvFiles, loadEnvironments, selectStages } from '../project.js';
import { Connections } from '../quality/connections.js';
import { workChecks } from '../quality/workCheck.js';
import { gatherWorkstationFacts, printChecks, workstationChecks } from './setup.js';

export interface DoctorResult {
  problems: number;
  warnings: number;
}

/** A check of `cova doctor`: ok, a warning or a problem, with an optional hint and help topic. */
export interface DoctorCheck {
  status: 'ok' | 'warn' | 'fail';
  message: string;
  /** Extra detail, shown dimmed (e.g. the variable's path). */
  detail?: string;
  hint?: string;
  /** `cova docs <topic>` that helps with a problem. */
  help?: string;
}

/** What `cova doctor` finds, in order: sections (with their checks), stages (with their facts and checks). */
export type DoctorItem =
  | { kind: 'section'; title: string; checks: DoctorCheck[] }
  | { kind: 'stage'; name: string; description?: string; facts: Array<[string, string]> }
  | { kind: 'check'; check: DoctorCheck };

/**
 * The checks of `cova doctor` one by one, so a screen can show them as they come: workstation (with `setup`),
 * Node.js (without), then every selected stage with its addresses, placeholders, plaintext values and secrets.
 */
export async function* doctorItems(
  root: string,
  selector?: string,
  options: { setup?: boolean } = {},
): AsyncGenerator<DoctorItem> {
  if (options.setup) {
    yield {
      kind: 'section',
      title: 'Workstation',
      checks: workstationChecks(gatherWorkstationFacts(root)),
    };
  } else {
    const major = Number(process.versions.node.split('.')[0]);
    yield {
      kind: 'section',
      title: 'Runtime',
      checks: [
        [22, 24].includes(major)
          ? { status: 'ok', message: `Node.js ${process.versions.node}` }
          : {
              status: 'warn',
              message: `Node.js ${process.versions.node} – Serenity/JS supports Node.js 22 and 24`,
            },
      ],
    };
  }

  const workspace = findWorkspace(root);
  if (workspace) {
    yield { kind: 'section', title: 'AI harness', checks: aiHarnessChecks(workspace.root) };
  }

  let environments: EnvironmentDefinition[];
  try {
    environments = await loadEnvironments(root);
  } catch (error) {
    yield {
      kind: 'section',
      title: 'Environments',
      checks: [
        {
          status: 'fail',
          message: error instanceof Error ? error.message : String(error),
          help: 'environments',
        },
      ],
    };
    return;
  }
  yield { kind: 'section', title: 'Environments', checks: [] };

  const selected = selectStages(environments, selector, { fallback: 'all' });
  loadDotenvFiles(
    root,
    selected.map((environment) => environment.name),
  );

  for (const environment of selected) {
    yield {
      kind: 'stage',
      name: environment.name,
      description: environment.description,
      facts: [
        ['web', environment.baseUrl],
        ['api', environment.apiUrl ?? environment.baseUrl],
        ...Object.entries(environment.databases).map(
          ([alias, database]) =>
            ['db', `${alias}${database.readOnly ? ' (read-only)' : ''}`] as [string, string],
        ),
        ['ai', AI_LEVEL_FACT[environment.ai]] as [string, string],
        ...(environment.production
          ? [['guard', 'production (read-only databases, onlyTags required)'] as [string, string]]
          : []),
        ...(environment.onlyTags.length > 0
          ? [['only', environment.onlyTags.join(', ')] as [string, string]]
          : []),
        ...(environment.excludeTags.length > 0
          ? [['excludes', environment.excludeTags.join(', ')] as [string, string]]
          : []),
      ],
    };

    for (const placeholder of findPlaceholders(environment)) {
      yield {
        kind: 'check',
        check: {
          status: 'fail',
          message: `${placeholder} is a placeholder – replace it with the real address`,
          help: 'environments',
        },
      };
    }

    for (const usage of listPlaintextValues(environment)) {
      yield {
        kind: 'check',
        check: { status: 'warn', message: `${usage.path} is stored in plain text`, detail: usage.reason },
      };
    }

    const secrets = listSecrets(environment);
    if (secrets.length === 0) {
      yield { kind: 'check', check: { status: 'ok', message: 'no secrets required' } };
    }
    for (const secret of secrets) {
      const present = Boolean(process.env[secret.variable]);
      yield {
        kind: 'check',
        check: present
          ? { status: 'ok', message: secret.variable, detail: secret.path }
          : secret.optional
            ? { status: 'warn', message: `${secret.variable} not set, optional`, detail: secret.path }
            : {
                status: 'fail',
                message: `${secret.variable} not set`,
                detail: secret.path,
                hint: `Set it in Jenkins or in .env.${environment.name}`,
                help: 'secrets',
              },
      };
    }
  }
}

const AI_LEVEL_FACT = {
  auto: 'auto – agents may read and interact',
  ask: 'ask – agents read; every interaction needs a person’s OK',
  blocked: 'blocked – no agent access',
} as const;

/** Commands the auto-approve list must never let through without a person's click. */
const MUST_ASK = [
  'npx playwright-cli snapshot',
  'npx playwright-cli click e1',
  'npx cova browser click e1 --confirmed',
  'npx cova run -p x',
];

/**
 * The repository-wide guard rails of AI agents: the auto-approve list lets nothing past that bypasses
 * `cova browser` or a person's confirmation, and the git hooks that mark AI-assisted commits are active.
 */
export function aiHarnessChecks(
  workspaceRoot: string,
  hooksPath: () => string | undefined = () => gitHooksPath(workspaceRoot),
): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  const rules = loadAutoApproveRules(workspaceRoot);
  const leaks = MUST_ASK.filter((command) => isAutoApproved(command, rules));
  checks.push(
    leaks.length > 0
      ? {
          status: 'fail',
          message: `.vscode/settings.json auto-approves ${leaks.map((command) => `"${command}"`).join(', ')}`,
          hint: 'Only "npx cova browser" without --confirmed and the read-only cova overviews may run without asking.',
          help: 'ai-assistant',
        }
      : { status: 'ok', message: 'auto-approve: only cova browser and read-only overviews' },
  );
  const hooks = ['prepare-commit-msg', 'post-commit'].filter(
    (hook) => !fs.existsSync(path.join(workspaceRoot, '.husky', hook)),
  );
  const active = hooksPath()?.replace(/\\/g, '/').replace(/\/$/, '');
  checks.push(
    hooks.length > 0
      ? { status: 'fail', message: `git hooks missing: ${hooks.join(', ')}`, detail: '.husky/' }
      : active !== '.husky/_'
        ? {
            status: 'warn',
            message: 'git hooks are not active – AI-assisted commits are not marked',
            hint: 'Run "npm install" in the repository root (it sets up husky).',
          }
        : { status: 'ok', message: 'git hooks mark AI-assisted commits (AI-Assisted trailer)' },
  );
  return checks;
}

function gitHooksPath(root: string): string | undefined {
  const result = spawnSync('git', ['config', 'core.hooksPath'], { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

/** Problems, warnings and help topics of all checks. */
export function doctorVerdict(items: DoctorItem[]): DoctorResult & { helpTopics: string[] } {
  const checks = items.flatMap((item) =>
    item.kind === 'section' ? item.checks : item.kind === 'check' ? [item.check] : [],
  );
  return {
    problems: checks.filter((check) => check.status === 'fail').length,
    warnings: checks.filter((check) => check.status === 'warn').length,
    helpTopics: [
      ...new Set(checks.flatMap((check) => (check.status === 'fail' && check.help ? [check.help] : []))),
    ],
  };
}

const printCheck = (check: DoctorCheck, indent: number) =>
  ({ ok, warn, fail })[check.status](
    `${check.message}${check.detail ? ` ${dim(`(${check.detail})`)}` : ''}`,
    indent,
  );

/** `cova doctor --work` – checks what COVA assumes about Jira, Confluence, Octane and Jenkins, one by one. */
export async function doctorWork(
  root: string,
  connections = new Connections({ root }),
): Promise<DoctorResult> {
  const items: DoctorItem[] = [];
  for await (const item of workChecks(root, connections)) {
    items.push(item);
    console.log(`\n${heading(item.title)}`);
    for (const check of item.checks) {
      printCheck(check, 0);
      if (check.hint) {
        console.log(dim(`    ${check.hint}`));
      }
    }
  }
  const { problems, warnings } = doctorVerdict(items);
  console.log(
    dim(
      `\n${problems} ${problems === 1 ? 'problem' : 'problems'}, ${warnings} ${warnings === 1 ? 'warning' : 'warnings'}. Nothing was changed. The last proof for Octane is to publish one case.`,
    ),
  );
  return { problems, warnings };
}

/**
 * `cova doctor` – validates all environment definitions and checks that the secrets of the selected
 * environments are available (from the shell, CI or .env files).
 */
export async function doctor(
  root: string,
  selector?: string,
  options: { setup?: boolean } = {},
): Promise<DoctorResult> {
  const items: DoctorItem[] = [];
  let problems = 0;
  let warnings = 0;
  for await (const item of doctorItems(root, selector, options)) {
    items.push(item);
    if (item.kind === 'section' && item.title === 'Workstation') {
      const result = printChecks('Workstation', item.checks);
      problems += result.problems;
      warnings += result.warnings;
      console.log('');
    } else if (item.kind === 'section') {
      console.log(heading(item.title));
      for (const check of item.checks) {
        printCheck(check, 0);
        if (check.help) {
          console.log(dim(`    Help: ${style.secondary(`cova docs ${check.help}`)}`));
        }
      }
      if (item.title === 'Runtime') {
        console.log('');
      }
    } else if (item.kind === 'stage') {
      console.log(
        `\n  ${style.accent('▸')} ${bold(item.name)}${item.description ? dim(` · ${item.description}`) : ''}`,
      );
      for (const [label, value] of item.facts) {
        console.log(`    ${dim(label.padEnd(8))} ${value}`);
      }
    } else {
      printCheck(item.check, 4);
    }
  }
  const verdict = doctorVerdict(items);
  // the workstation checks are counted by printChecks (its result is what tests and CI see)
  const workstation = items.find((item) => item.kind === 'section' && item.title === 'Workstation');
  if (workstation?.kind === 'section') {
    const own = doctorVerdict([workstation]);
    problems += verdict.problems - own.problems;
    warnings += verdict.warnings - own.warnings;
  } else {
    problems = verdict.problems;
    warnings = verdict.warnings;
  }
  const failedToLoad = items.some(
    (item) => item.kind === 'section' && item.title === 'Environments' && item.checks.length > 0,
  );
  if (failedToLoad) {
    return { problems, warnings };
  }

  console.log('');
  const lines =
    problems > 0
      ? [
          style.red(`${symbols.fail} ${voice.problems(problems)}`) +
            (warnings > 0
              ? style.yellow(`  ${symbols.warn} ${warnings} warning${warnings === 1 ? '' : 's'}`)
              : ''),
          dim('Replace placeholders; set missing secrets in Jenkins or in .env.<stage>.'),
          dim(
            `Help: ${(verdict.helpTopics.length > 0 ? verdict.helpTopics : ['environments']).map((topic) => style.secondary(`cova docs ${topic}`)).join('  ·  ')}`,
          ),
        ]
      : [
          style.green(`${symbols.ok} ${voice.nominal}`) +
            (warnings > 0
              ? style.yellow(`  ${symbols.warn} ${warnings} warning${warnings === 1 ? '' : 's'}`)
              : ''),
        ];
  console.log(box(lines, { title: voice.systemsCheck, color: problems > 0 ? style.red : style.green }));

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
