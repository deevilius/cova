#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';

import { complete, fileContext } from '@comdirect-qa/cova-engine/commands/completion.js';
import {
  allOptions,
  type CommandSpec,
  commandNames,
  commandSpec,
  globalOptions,
  renamedCommands,
  renamedOptions,
} from '@comdirect-qa/cova-engine/commandSpec.js';
import { type CliValues, createContext, dispatch, resolveSubcommand } from './handlers/index.js';
import { commandHelp, globalHelp, usageLine } from './help.js';
import { CliError, didYouMean, isInteractive, isUserError } from '@comdirect-qa/cova-engine/output.js';
import { style } from '@comdirect-qa/cova-engine/ui/theme.js';
import { version } from '@comdirect-qa/cova-engine/version.js';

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

  if (argv[0] === 'browser') {
    // the arguments belong to playwright-cli (--depth=4, --regex …): passed on as they are, not parsed by cova
    const { runBrowser } = await import('@comdirect-qa/cova-engine/commands/browser.js');
    return runBrowser(argv.slice(1));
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
  const values = parsed.values as CliValues;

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
    const { app } = await import('@comdirect-qa/cova-server/app.js');
    return app(version);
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
  const subcommand = resolveSubcommand(spec, rest, interactive);

  return dispatch(createContext({ spec, args: rest, subcommand, values, extraArgs, interactive }));
}

/** Runs the `cova` command with the arguments of this process and sets its exit code. Used by `bin/cova.js`. */
export function runCli(argv: string[] = process.argv.slice(2)): Promise<void> {
  return main(argv).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      if (isUserError(error)) {
        const exitCode = error.exitCode ?? 1;
        console.error(exitCode === 130 ? dim('Cancelled.') : style.red(`✘ ${error.message}`));
        process.exitCode = exitCode;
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

// run directly (`node dist/cli.js …`), not imported
if (process.argv[1] && import.meta.filename === realpathSync(process.argv[1])) {
  void runCli();
}
