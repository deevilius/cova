#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';

import { agentByName, runAgent } from './commands/agent';
import { runCheck } from './commands/check';
import { postComment, printComments, printPage, testConnection } from './commands/confluence';
import { codegen, debug, ui } from './commands/debug';
import { complete, completionScript, fileContext, writeTagsCache } from './commands/completion';
import { doctor } from './commands/doctor';
import { printEnvironments, projectEnvironments } from './commands/env';
import { init } from './commands/init';
import { overviewJson, printOverview, projectOverview, tagCounts } from './commands/list';
import { newEnvironment } from './commands/newEnvironment';
import { newSpec } from './commands/newSpec';
import { docs } from './commands/docs';
import { collectReports, report } from './commands/report';
import type { RunOptions } from './commands/run';
import {
  allOptions,
  type CommandSpec,
  commandNames,
  commandSpec,
  globalOptions,
  renamedCommands,
  renamedOptions,
} from './commandSpec';
import { commandHelp, globalHelp, usageLine } from './help';
import { actions, chooseProjects, chooseStageReport, interactiveMenu } from './interactive';
import { CliError, didYouMean, isInteractive } from './output';
import { exitCodeOf, runProjects } from './runProjects';
import { projectFiles, specDirectory, type SpecKind, specKinds } from './templates';
import { confirmProduction, productionStages } from './ui/guard';
import { formatPreview, previewRun } from './ui/preview';
import { answer, loadPrompts } from './ui/prompts';
import { style } from './ui/theme';
import { findWorkspace, type ProjectInfo, selectProjects } from './workspace';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { version } = require('../package.json') as { version: string };

const { dim } = style;

export const HELP = globalHelp(version);

const parseOptions: ParseArgsOptionsConfig = Object.fromEntries(
  allOptions().map((option) => [
    option.name,
    {
      type: option.type,
      ...(option.short ? { short: option.short } : {}),
      ...(option.multiple ? { multiple: true } : {}),
    },
  ]),
);

/** Fails with the replacement of a removed option, e.g. `--env` → `--stage`. */
function rejectRenamedOptions(args: string[]): void {
  for (const arg of args) {
    const name = arg.split('=')[0]!;
    if (renamedOptions[name]) {
      throw new CliError(`${name} is now ${renamedOptions[name]}.`, 2);
    }
  }
}

/** Fails when an option is given that the command does not have, e.g. `cova list --yes`. */
function rejectForeignOptions(spec: CommandSpec, used: string[], extraArgs: string[]): void {
  const allowed = new Set([...spec.options, ...globalOptions].map((option) => option.name));
  for (const name of used) {
    if (!allowed.has(name)) {
      throw new CliError(
        `"cova ${spec.name}" has no option --${name}. Usage: ${usageLine(spec)}  ·  cova ${spec.name} --help`,
        2,
      );
    }
  }
  if (extraArgs.length > 0 && !spec.passThrough) {
    throw new CliError(`"cova ${spec.name}" passes nothing on after "--". Usage: ${usageLine(spec)}`, 2);
  }
}

/** The subcommand of `new`, `ai` and `confluence`, or an error with what exists. */
function subcommand(
  spec: CommandSpec,
  name: string | undefined,
  renamed: Record<string, string> = {},
): string {
  const names = spec.subcommands?.map((sub) => sub.name) ?? [];
  if (name && names.includes(name)) {
    return name;
  }
  if (name && renamed[name]) {
    throw new CliError(`"cova ${spec.name} ${name}" is now "${renamed[name]}".`, 2);
  }
  throw new CliError(
    `${name ? `Unknown: "cova ${spec.name} ${name}".${didYouMean(name, names)}` : `"cova ${spec.name}" needs one of: ${names.join(', ')}.`} ` +
      `Usage: ${usageLine(spec)}`,
    2,
  );
}

/** At a terminal: lists the files `--force` would overwrite and asks. Returns false when the person says no. */
async function confirmOverwrite(
  files: string[],
  { force, interactive }: { force?: boolean; interactive: boolean },
) {
  const existing = files.filter((file) => fs.existsSync(file));
  if (!force || !interactive || existing.length === 0) {
    return true;
  }
  const p = await loadPrompts();
  p.log.warn(
    `--force overwrites:\n${existing.map((file) => `  ${path.relative(process.cwd(), file)}`).join('\n')}`,
  );
  return answer(await p.confirm({ message: 'Overwrite these files?', initialValue: false }));
}

export async function main(argv: string[]): Promise<number> {
  if (argv[0] === '__complete') {
    // the shell script signals an empty word being completed (Windows PowerShell drops empty arguments)
    const words = process.env.COVA_COMPLETE_EMPTY === '1' ? [...argv.slice(1), ''] : argv.slice(1);
    const candidates = await complete(words, fileContext(process.cwd(), words));
    if (candidates.length > 0) {
      console.log(candidates.join('\n'));
    }
    return 0;
  }

  const separator = argv.indexOf('--');
  const ownArgs = separator === -1 ? argv : argv.slice(0, separator);
  const extraArgs = separator === -1 ? [] : argv.slice(separator + 1);

  rejectRenamedOptions(ownArgs);
  let parsed;
  try {
    parsed = parseArgs({
      args: ownArgs,
      allowPositionals: true,
      allowNegative: true,
      strict: true,
      tokens: true,
      options: parseOptions,
    });
  } catch (error) {
    const unknown = /Unknown option '([^']+)'/.exec((error as Error).message)?.[1];
    if (unknown) {
      const command = commandSpec(ownArgs.find((arg) => !arg.startsWith('-')));
      const flags = [...(command?.options ?? []), ...globalOptions].map((option) => `--${option.name}`);
      throw new CliError(
        `Unknown option ${unknown}.${didYouMean(unknown, flags)} Run "cova ${command ? `${command.name} ` : ''}--help".`,
        2,
      );
    }
    throw error;
  }
  const { positionals, tokens } = parsed;
  const values = parsed.values as {
    help?: boolean;
    version?: boolean;
    dir?: string;
    project?: string;
    interactive?: boolean;
    stage?: string;
    browsers?: string;
    tag?: string[];
    'exclude-tag'?: string[];
    'last-failed'?: boolean;
    'dry-run'?: boolean;
    'allow-production'?: boolean;
    playwright?: boolean;
    collect?: string;
    tests?: boolean;
    stages?: boolean;
    json?: boolean;
    setup?: boolean;
    'base-url'?: string;
    'api-url'?: string;
    'with-db'?: boolean;
    name?: string;
    force?: boolean;
    print?: boolean;
    handover?: boolean;
    yes?: boolean;
    file?: string;
  };

  const [command, ...rest] = positionals;
  const interactive = isInteractive(values.interactive);

  if (values.version) {
    console.log(version);
    return 0;
  }
  if (command === 'help') {
    const spec = commandSpec(rest[0]);
    console.log(spec ? commandHelp(spec) : HELP);
    return 0;
  }
  if (!command) {
    if (values.help || !interactive) {
      console.log(HELP);
      return 0;
    }
    return interactiveMenu(selection(), version);
  }

  const spec = commandSpec(command);
  if (!spec) {
    if (renamedCommands[command]) {
      throw new CliError(
        `"cova ${command}" is now "${renamedCommands[command]}". Run "cova --help" for all commands.`,
        2,
      );
    }
    throw new CliError(
      `Unknown command "${command}".${didYouMean(command, commandNames)} Run "cova --help".`,
      2,
    );
  }
  if (values.help) {
    console.log(commandHelp(spec));
    return 0;
  }
  rejectForeignOptions(
    spec,
    tokens.flatMap((token) => (token.kind === 'option' ? [token.name] : [])),
    extraArgs,
  );

  function selection() {
    return selectProjects(process.cwd(), { dir: values.dir, project: values.project });
  }

  /** The projects to work on: selected ones, else asked for, else an error listing them. */
  const projects = async (multiple: boolean, { all = false } = {}): Promise<ProjectInfo[]> => {
    const current = selection();
    if (current.projects.length > 0 || current.candidates.length === 1) {
      return chooseProjects(current, { multiple, message: '' });
    }
    if (all) {
      return current.candidates;
    }
    if (interactive) {
      return chooseProjects(current, { multiple, message: multiple ? 'Which projects?' : 'Which project?' });
    }
    throw new CliError(
      `Several projects found – choose with -p <name>${multiple ? ' (comma-separated or "all")' : ''}: ` +
        current.candidates.map((project) => project.name).join(', '),
    );
  };
  const project = async () => (await projects(false))[0]!;
  const firstStage = values.stage
    ?.split(',')
    .map((stage) => stage.trim())
    .find(Boolean);

  /** Asks before production; false: the person backed out. */
  const productionOk = async (roots: string[], selector: string | undefined) =>
    confirmProduction(await productionStages(roots, selector), {
      allow: values['allow-production'],
      interactive,
    });

  switch (spec.name) {
    case 'run': {
      const selected = await projects(true);
      const options: RunOptions = {
        env: values.stage,
        browsers: values.browsers,
        tags: values.tag,
        excludeTags: values['exclude-tag'],
        lastFailed: values['last-failed'],
        extraArgs,
      };
      if (values['dry-run']) {
        const rows = previewRun(await Promise.all(selected.map(projectOverview)), options);
        console.log(formatPreview(rows, options).join('\n'));
        console.log(dim('  dry run – nothing started'));
        return 0;
      }
      if (
        !(await productionOk(
          selected.map((current) => current.root),
          values.stage,
        ))
      ) {
        return 0;
      }
      return exitCodeOf(await runProjects(selected, options));
    }

    case 'debug': {
      const current = await project();
      if (!(await productionOk([current.root], firstStage))) {
        return 0;
      }
      return debug(current.root, {
        env: firstStage,
        browsers: values.browsers,
        target: rest[0],
        tags: values.tag,
      });
    }

    case 'ui': {
      const current = await project();
      if (!(await productionOk([current.root], values.stage))) {
        return 0;
      }
      return ui(current.root, { env: values.stage, browsers: values.browsers });
    }

    case 'record': {
      const current = await project();
      if (!(await productionOk([current.root], firstStage))) {
        return 0;
      }
      return codegen(current.root, { env: firstStage, path: rest[0], browser: values.browsers });
    }

    case 'report': {
      if (values.collect) {
        const collected = collectReports(await projects(true, { all: true }), values.collect);
        console.log(
          `${style.green('✔')} ${collected.length} report(s) collected – overview: ${style.secondary(path.join(values.collect, 'index.html'))}`,
        );
        return 0;
      }
      return report((await project()).root, {
        playwright: values.playwright,
        env: values.stage,
        chooseStage: interactive ? chooseStageReport : undefined,
      });
    }

    case 'list': {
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
    }

    case 'doctor': {
      let problems = 0;
      const selected = await projects(true);
      for (const [index, current] of selected.entries()) {
        if (selected.length > 1) {
          console.log(
            `${index > 0 ? '\n' : ''}${style.accent('━━')} ${style.bold(current.name)} ${style.accent('━'.repeat(40))}\n`,
          );
        }
        const result = await doctor(current.root, values.stage, { setup: values.setup && index === 0 });
        problems += result.problems;
      }
      return problems > 0 ? 1 : 0;
    }

    case 'new': {
      if (!rest[0] && interactive) {
        return actions.new(selection());
      }
      const what = subcommand(spec, rest[0], { env: 'cova new stage', environment: 'cova new stage' });
      const [name, extra] = rest.slice(1);
      if (what === 'project') {
        if (!name) {
          if (interactive) {
            return actions.new(selection());
          }
          throw new CliError(`Usage: cova new project <name> [--base-url <url>] [--api-url <url>]`, 2);
        }
        if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
          throw new CliError(
            `Project names use lowercase letters, digits and dashes, e.g. "onlinebanking". Got "${name}".`,
          );
        }
        const workspace = findWorkspace(process.cwd());
        const dir = values.dir
          ? path.resolve(values.dir)
          : workspace
            ? path.join(workspace.root, 'projects', name)
            : path.resolve(name);
        const files = Object.keys(
          projectFiles({ packageName: values.name ?? name, baseUrl: 'https://example.com/' }),
        );
        if (
          !(await confirmOverwrite(
            files.map((file) => path.join(dir, file)),
            { force: values.force, interactive },
          ))
        ) {
          return 0;
        }
        init({
          dir,
          name: values.name ?? name,
          baseUrl: values['base-url'],
          apiUrl: values['api-url'],
          force: values.force,
        });
        return 0;
      }
      if (what === 'stage') {
        if (!name || !values['base-url']) {
          if (interactive) {
            return actions.new(selection());
          }
          throw new CliError(
            'Usage: cova new stage <name> --base-url <url> [--api-url <url>] [--with-db]',
            2,
          );
        }
        const root = (await project()).root;
        if (
          !(await confirmOverwrite([path.join(root, 'environments', `${name}.ts`)], {
            force: values.force,
            interactive,
          }))
        ) {
          return 0;
        }
        newEnvironment(root, {
          name,
          baseUrl: values['base-url'],
          apiUrl: values['api-url'],
          withDatabase: values['with-db'],
          force: values.force,
        });
        return 0;
      }
      if (!name || !extra) {
        if (interactive) {
          return actions.new(selection());
        }
        throw new CliError(`Usage: cova new spec <${specKinds.join('|')}> <name>`, 2);
      }
      const root = (await project()).root;
      if (specKinds.includes(name as SpecKind)) {
        const file = path.join(root, 'spec', specDirectory(name as SpecKind), `${extra}.spec.ts`);
        if (!(await confirmOverwrite([file], { force: values.force, interactive }))) {
          return 0;
        }
      }
      newSpec(root, name, extra, { force: values.force });
      return 0;
    }

    case 'ai': {
      if (!rest[0] && interactive) {
        return actions.agent(selection());
      }
      const which = subcommand(spec, rest[0]);
      const agent = agentByName(which)!;
      const input = rest.slice(1).join(' ');
      if (agent === 'analyst') {
        return runCheck(input, { print: values.print, yes: values.yes, interactive });
      }
      if (values.yes) {
        throw new CliError(`--yes only applies to "cova ai check".`, 2);
      }
      // the reviewer needs no project; the others ask for one when it is not clear
      const current = selection();
      const chosen =
        agent === 'reviewer'
          ? current.projects.length === 1
            ? current.projects[0]
            : undefined
          : current.projects.length > 0 || current.candidates.length === 1 || interactive
            ? await project()
            : undefined;
      if (values.print && values.handover) {
        throw new CliError('Use either --print or --handover.', 2);
      }
      return runAgent(agent, { project: chosen, input }, { print: values.print, handover: values.handover });
    }

    case 'docs':
      return docs(rest[0]);

    case 'confluence': {
      const what = subcommand(spec, rest[0]);
      const page = rest[1];
      if (what === 'test') {
        return testConnection();
      }
      if (!page) {
        throw new CliError(
          `Usage: cova confluence ${what} <page url|id>${what === 'comment' ? ' --file <md>' : ''}`,
          2,
        );
      }
      if (what === 'page') {
        return printPage(page, { json: values.json });
      }
      if (what === 'comments') {
        return printComments(page, { json: values.json });
      }
      return postComment(page, values.file, { yes: values.yes, interactive });
    }

    case 'completion': {
      const [shell] = rest;
      if (!shell) {
        throw new CliError('Usage: cova completion <powershell|bash>', 2);
      }
      process.stdout.write(completionScript(shell));
      return 0;
    }
  }
  throw new CliError(`"cova ${spec.name}" is not implemented.`);
}

/** Runs the `cova` command with the arguments of this process and sets its exit code. Used by `bin/cova.js`. */
export function runCli(argv: string[] = process.argv.slice(2)): Promise<void> {
  return main(argv).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      if (error instanceof CliError) {
        console.error(error.exitCode === 130 ? dim('Cancelled.') : style.red(`✘ ${error.message}`));
        process.exitCode = error.exitCode;
      } else if (
        error instanceof Error &&
        'code' in error &&
        String(error.code).startsWith('ERR_PARSE_ARGS')
      ) {
        console.error(style.red(`✘ ${error.message}`));
        console.error(dim('Run "cova --help" for usage.'));
        process.exitCode = 2;
      } else {
        console.error(error);
        process.exitCode = 1;
      }
    },
  );
}

if (require.main === module) {
  void runCli();
}
