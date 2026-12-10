#!/usr/bin/env node
import { parseArgs } from 'node:util';

import { doctor } from './commands/doctor';
import { init } from './commands/init';
import { newEnvironment } from './commands/newEnvironment';
import { newSpec } from './commands/newSpec';
import { report } from './commands/report';
import { run } from './commands/run';
import { bold, CliError, dim, red } from './output';
import { findProjectRoot } from './project';
import { specKinds } from './templates';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { version } = require('../package.json') as { version: string };

const HELP = `${bold('tyrell')} ${dim(`v${version}`)} – Serenity/JS + Playwright Test automation framework

${bold('Usage')}
  tyrell init <dir> [--name <package>] [--base-url <url>] [--api-url <url>] [--force]
  tyrell new env <name> --base-url <url> [--api-url <url>] [--with-db] [--force]
  tyrell new spec <${specKinds.join('|')}> <name> [--force]
  tyrell doctor [--env <names>] [--setup]
  tyrell run [--env <names>] [--browsers <list>] [--tag <tags>] [--exclude-tag <tags>] [-- <playwright args>]
  tyrell report [--playwright]

${bold('Options')}
  --dir <path>   Tyrell project directory (default: closest directory with playwright.config.ts)
  -h, --help     Show this help
  -v, --version  Show the version

${bold('Examples')}
  tyrell init projects/shop --base-url https://shop.example.com --api-url https://api.shop.example.com
  tyrell new env staging --base-url https://staging.shop.example.com --with-db
  tyrell new spec a11y checkout
  tyrell doctor --env staging
  tyrell doctor --setup                  (also checks Node, npm registry/Nexus, proxy, CA certs, browsers, Git remote)
  tyrell run --env staging,prod --browsers chromium,firefox --tag @smoke
  tyrell run --env local -- --headed --workers 1
`;

export async function main(argv: string[]): Promise<number> {
  const separator = argv.indexOf('--');
  const ownArgs = separator === -1 ? argv : argv.slice(0, separator);
  const extraArgs = separator === -1 ? [] : argv.slice(separator + 1);

  const { values, positionals } = parseArgs({
    args: ownArgs,
    allowPositionals: true,
    strict: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      dir: { type: 'string' },
      name: { type: 'string' },
      'base-url': { type: 'string' },
      'api-url': { type: 'string' },
      'with-db': { type: 'boolean' },
      force: { type: 'boolean' },
      env: { type: 'string', short: 'e' },
      browsers: { type: 'string', short: 'b' },
      tag: { type: 'string', short: 't', multiple: true },
      'exclude-tag': { type: 'string', multiple: true },
      playwright: { type: 'boolean' },
      setup: { type: 'boolean' },
    },
  });

  const [command, ...rest] = positionals;

  if (values.version) {
    console.log(version);
    return 0;
  }
  if (values.help || !command || command === 'help') {
    console.log(HELP);
    return 0;
  }

  const projectRoot = () => findProjectRoot(values.dir ?? process.cwd());

  switch (command) {
    case 'init': {
      const [dir] = rest;
      if (!dir) {
        throw new CliError('Usage: tyrell init <dir> [--base-url <url>] [--api-url <url>]');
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
          throw new CliError('Usage: tyrell new env <name> --base-url <url> [--api-url <url>] [--with-db]');
        }
        newEnvironment(projectRoot(), {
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
          throw new CliError(`Usage: tyrell new spec <${specKinds.join('|')}> <name>`);
        }
        newSpec(projectRoot(), kind, name, { force: values.force });
        return 0;
      }
      throw new CliError('Usage: tyrell new <env|spec> ...');
    }

    case 'doctor': {
      const result = await doctor(projectRoot(), values.env, { setup: values.setup });
      return result.problems > 0 ? 1 : 0;
    }

    case 'run':
    case 'test':
      return run(projectRoot(), {
        env: values.env,
        browsers: values.browsers,
        tags: values.tag,
        excludeTags: values['exclude-tag'],
        extraArgs,
      });

    case 'report':
      return report(projectRoot(), { playwright: values.playwright });

    default:
      throw new CliError(`Unknown command "${command}". Run "tyrell --help".`);
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      if (error instanceof CliError) {
        console.error(red(`✘ ${error.message}`));
        process.exitCode = error.exitCode;
      } else if (
        error instanceof Error &&
        'code' in error &&
        String(error.code).startsWith('ERR_PARSE_ARGS')
      ) {
        console.error(red(`✘ ${error.message}`));
        console.error(dim('Run "tyrell --help" for usage.'));
        process.exitCode = 2;
      } else {
        console.error(error);
        process.exitCode = 1;
      }
    },
  );
}
