#!/usr/bin/env node
import path from 'node:path';
import { parseArgs } from 'node:util';

import { agentByName, agentNames, runAgent } from './commands/agent';
import { runCheck } from './commands/check';
import { postComment, printComments, printPage, testConnection } from './commands/confluence';
import { codegen, debug, ui } from './commands/debug';
import { commands, complete, completionScript, fileContext, writeTagsCache } from './commands/completion';
import { doctor } from './commands/doctor';
import { printEnvironments, projectEnvironments } from './commands/env';
import { init } from './commands/init';
import { overviewJson, printOverview, projectOverview, tagCounts } from './commands/list';
import { newEnvironment } from './commands/newEnvironment';
import { newSpec } from './commands/newSpec';
import { docs } from './commands/docs';
import { collectReports, report } from './commands/report';
import { actions, chooseProjects, chooseStageReport, interactiveMenu } from './interactive';
import { CliError, isInteractive } from './output';
import { exitCodeOf, runProjects } from './runProjects';
import { specKinds } from './templates';
import { banner, style } from './ui/theme';
import { type ProjectInfo, selectProjects } from './workspace';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { version } = require('../package.json') as { version: string };

const { bold, dim, secondary: c } = style;

export const HELP = `${banner(version)}
${bold('Usage')}  cova ${dim('[command] [options]')}   ${dim('·')}   ${dim('without a command: interactive menu')}

${bold('Run & debug')}
  ${c('run')}        ${dim('[--env <stages>] [--browsers <list>] [--tag <tags>] [--exclude-tag <tags>] [--last-failed] [-- <playwright args>]')}
  ${c('debug')}      ${dim('[<spec>[:line]] [--env <stage>] [--browsers <browser>]')}   headed browser + Playwright Inspector
  ${c('ui')}         ${dim('[--env <stages>]')}                                       Playwright UI mode
  ${c('codegen')}    ${dim('[<path>] [--env <stage>] [--browsers <browser>]')}        record selectors on a stage
  ${c('report')}     ${dim('[--env <stage>] [--playwright]')}                         open the Serenity/JS (or Playwright) report of a stage
  ${c('report')}     ${dim('--collect <dir>')}                                        all projects × stages into one folder with an overview page

${bold('Overview & setup')}
  ${c('list')}       ${dim('[--tests] [--json]')}                                     projects, stages, browsers, tags, tests
  ${c('env')}        ${dim('[--env <stages>] [--json]')}                              base URL, API URL, roles, tag filters (no secrets)
  ${c('doctor')}     ${dim('[--env <stages>] [--setup]')}                             check stages, secrets, placeholders (and the machine)

${bold('Create')}
  ${c('init')}       ${dim('<dir> [--name <package>] [--base-url <url>] [--api-url <url>]')}
  ${c('new env')}    ${dim('<name> --base-url <url> [--api-url <url>] [--with-db]')}
  ${c('new spec')}   ${dim(`<${specKinds.join('|')}> <name>`)}

${bold('AI agents')} ${dim('(GitHub Copilot CLI, started in the repository root)')}
  ${c('plan')}       ${dim('[<user story>]')}                                         cova-planner: user story → test plan
  ${c('write')}      ${dim('[<plan file | description>]')}                            cova-generator: Screenplay code + specs
  ${c('heal')}       ${dim('[<spec>[:line]]')}                                        cova-healer: diagnose and fix a red test
  ${c('review')}     ${dim('[<base branch>]')}                                        cova-reviewer: read-only review of the changes
  ${c('check')}      ${dim('<confluence page> [--yes]')}                              cova-analyst: requirement → criteria catalog → comment
  ${c('agent')}      ${dim('<planner|generator|healer|reviewer|analyst> [<text>]')}           the same, by agent name
  ${dim('… --print')}                                                      only print the prompt – for Copilot Chat or any chat

${bold('Confluence')} ${dim('(CONFLUENCE_URL, CONFLUENCE_TOKEN in .env – cova docs requirements)')}
  ${c('confluence test')}                                                     settings and connection
  ${c('confluence page')}     ${dim('<page> [--json]')}                               a page as Markdown
  ${c('confluence comments')} ${dim('<page> [--json]')}                               its comments and replies
  ${c('confluence comment')}  ${dim('<page> --file <md> [--yes]')}                    post a comment after you confirmed

${bold('Help')}
  ${c('docs')}       ${dim('[<topic>]')}                                              the documentation in your browser – offline, e.g. ${c('cova docs reports')}

${bold('Shell')}
  ${c('completion')} ${dim('<powershell|bash>')}                                      tab completion for commands, projects, stages, tags

${bold('Options')}
  -p, --project <names>   projects of the repository (folder names, comma-separated, or "all")
  --dir <path>            project directory (default: the project containing the current directory)
  --no-interactive        never ask questions (automatic in CI and when output is piped)
  --force                 overwrite existing files (init, new)
  -h, --help · -v, --version

${bold('Examples')}
  ${dim('$')} cova                                  ${dim('# menu')}
  ${dim('$')} cova run -p protrader --env int --tag @smoke
  ${dim('$')} cova run -p all --env abn --browsers chromium
  ${dim('$')} cova debug spec/web/home.spec.ts:7 --env int
  ${dim('$')} cova list -p comdirect-web --tests
  ${dim('$')} cova env -p saucedemo --env test --json
  ${dim('$')} cova doctor --setup
  ${dim('$')} cova docs secrets
  ${dim('$')} cova heal spec/web/cart.spec.ts:12 -p saucedemo
  ${dim('$')} npx cova completion powershell | Out-String | Invoke-Expression

${bold('New here?')}  ${c('cova docs start')} ${dim('– from zero to the first green test in 5 minutes')}
`;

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

  const { values, positionals } = parseArgs({
    args: ownArgs,
    allowPositionals: true,
    allowNegative: true,
    strict: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      dir: { type: 'string' },
      project: { type: 'string', short: 'p' },
      interactive: { type: 'boolean' },
      name: { type: 'string' },
      'base-url': { type: 'string' },
      'api-url': { type: 'string' },
      'with-db': { type: 'boolean' },
      force: { type: 'boolean' },
      env: { type: 'string', short: 'e' },
      browsers: { type: 'string', short: 'b' },
      tag: { type: 'string', short: 't', multiple: true },
      'exclude-tag': { type: 'string', multiple: true },
      'last-failed': { type: 'boolean' },
      playwright: { type: 'boolean' },
      collect: { type: 'string' },
      setup: { type: 'boolean' },
      tests: { type: 'boolean' },
      json: { type: 'boolean' },
      print: { type: 'boolean' },
      file: { type: 'string' },
      yes: { type: 'boolean', short: 'y' },
    },
  });

  const [command, ...rest] = positionals;
  const interactive = isInteractive(values.interactive);

  if (values.version) {
    console.log(version);
    return 0;
  }
  if (values.help || command === 'help') {
    console.log(HELP);
    return 0;
  }

  const selection = () => selectProjects(process.cwd(), { dir: values.dir, project: values.project });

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
      `Several projects found – choose with --project <name>${multiple ? ' (comma-separated or "all")' : ''}: ` +
        current.candidates.map((project) => project.name).join(', '),
    );
  };
  const project = async () => (await projects(false))[0]!;

  if (!command) {
    if (interactive) {
      return interactiveMenu(selection(), version);
    }
    console.log(HELP);
    return 0;
  }

  switch (command) {
    case 'init': {
      const [dir] = rest;
      if (!dir) {
        if (interactive) {
          return actions.new(selection());
        }
        throw new CliError('Usage: cova init <dir> [--base-url <url>] [--api-url <url>]');
      }
      init({
        dir,
        name: values.name,
        baseUrl: values['base-url'],
        apiUrl: values['api-url'],
        force: values.force,
      });
      return 0;
    }

    case 'new': {
      const [what, ...args] = rest;
      if (what === 'env' || what === 'environment') {
        const [name] = args;
        if (!name || !values['base-url']) {
          if (interactive) {
            return actions.new(selection());
          }
          throw new CliError('Usage: cova new env <name> --base-url <url> [--api-url <url>] [--with-db]');
        }
        newEnvironment((await project()).root, {
          name,
          baseUrl: values['base-url'],
          apiUrl: values['api-url'],
          withDatabase: values['with-db'],
          force: values.force,
        });
        return 0;
      }
      if (what === 'spec') {
        const [kind, name] = args;
        if (!kind || !name) {
          if (interactive) {
            return actions.new(selection());
          }
          throw new CliError(`Usage: cova new spec <${specKinds.join('|')}> <name>`);
        }
        newSpec((await project()).root, kind, name, { force: values.force });
        return 0;
      }
      if (interactive) {
        return actions.new(selection());
      }
      throw new CliError('Usage: cova new <env|spec> ...');
    }

    case 'doctor': {
      let problems = 0;
      const selected = await projects(true);
      for (const [index, current] of selected.entries()) {
        if (selected.length > 1) {
          console.log(
            `${index > 0 ? '\n' : ''}${style.accent('━━')} ${bold(current.name)} ${style.accent('━'.repeat(40))}\n`,
          );
        }
        const result = await doctor(current.root, values.env, { setup: values.setup && index === 0 });
        problems += result.problems;
      }
      return problems > 0 ? 1 : 0;
    }

    case 'run':
    case 'test': {
      const runs = await runProjects(await projects(true), {
        env: values.env,
        browsers: values.browsers,
        tags: values.tag,
        excludeTags: values['exclude-tag'],
        lastFailed: values['last-failed'],
        extraArgs,
      });
      return exitCodeOf(runs);
    }

    case 'list': {
      const selected = await projects(true, { all: true });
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

    case 'env': {
      const selected = await projects(true, { all: true });
      const summaries = (
        await Promise.all(selected.map((current) => projectEnvironments(current, values.env)))
      ).flat();
      if (values.json) {
        console.log(JSON.stringify(summaries, null, 2));
      } else {
        printEnvironments(summaries);
      }
      return 0;
    }

    case 'debug':
      return debug((await project()).root, {
        env: values.env,
        browsers: values.browsers,
        target: rest[0],
        tags: values.tag,
      });

    case 'ui':
      return ui((await project()).root, { env: values.env, browsers: values.browsers });

    case 'codegen':
      return codegen((await project()).root, { env: values.env, path: rest[0], browser: values.browsers });

    case 'report': {
      if (values.collect) {
        const collected = collectReports(await projects(true, { all: true }), values.collect);
        console.log(
          `${style.green('✔')} ${collected.length} report(s) collected – overview: ${c(path.join(values.collect, 'index.html'))}`,
        );
        return 0;
      }
      const current = await project();
      return report(current.root, {
        playwright: values.playwright,
        env: values.env,
        chooseStage: interactive ? chooseStageReport : undefined,
      });
    }

    case 'docs':
      return docs(rest[0]);

    case 'check':
      return runCheck(rest.join(' '), { print: values.print, yes: values.yes, interactive });

    case 'confluence': {
      const [what, page] = rest;
      if (what === 'test') {
        return testConnection();
      }
      if (what === 'page' && page) {
        return printPage(page, { json: values.json });
      }
      if (what === 'comments' && page) {
        return printComments(page, { json: values.json });
      }
      if (what === 'comment' && page) {
        return postComment(page, values.file, { yes: values.yes, interactive });
      }
      throw new CliError(
        'Usage: cova confluence test | <page|comments|comment> <page url|id> [--json] [--file <md>] [--yes]',
      );
    }

    case 'agent':
    case 'plan':
    case 'write':
    case 'heal':
    case 'review': {
      const words = command === 'agent' ? rest.slice(1) : rest;
      const agent = agentByName(command === 'agent' ? rest[0] : command);
      if (!agent) {
        if (command === 'agent' && !rest[0] && interactive) {
          return actions.agent(selection());
        }
        throw new CliError(`Usage: cova agent <${agentNames.join('|')}> [<text>]`);
      }
      if (agent === 'analyst') {
        return runCheck(words.join(' '), { print: values.print, yes: values.yes, interactive });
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
      return runAgent(agent, { project: chosen, input: words.join(' ') }, { print: values.print });
    }

    case 'completion': {
      const [shell] = rest;
      if (!shell) {
        throw new CliError('Usage: cova completion <powershell|bash>');
      }
      process.stdout.write(completionScript(shell));
      return 0;
    }

    default: {
      const suggestion = commands.find((candidate) => candidate.startsWith(command.slice(0, 2)));
      throw new CliError(
        `Unknown command "${command}".${suggestion ? ` Did you mean "${suggestion}"?` : ''} Run "cova --help".`,
      );
    }
  }
}

/** Runs the `cova` command with the arguments of this process and sets its exit code. Used by `bin/cova.js`. */
export function runCli(argv: string[] = process.argv.slice(2)): Promise<void> {
  return main(argv).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      if (error instanceof CliError) {
        if (error.exitCode !== 130) {
          console.error(style.red(`✘ ${error.message}`));
        }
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
