import {
  type CommandSpec,
  commandSpecs,
  globalOptions,
  type OptionSpec,
} from '@comdirect-qa/cova-engine/commandSpec.js';
import { banner, pad, style } from '@comdirect-qa/cova-engine/ui/theme.js';

const { bold, dim, secondary: c } = style;

const flag = (option: OptionSpec) =>
  [
    option.short ? `-${option.short}, ` : '    ',
    `--${option.name === 'interactive' ? 'no-interactive' : option.name}`,
    option.value ? ` ${option.value}` : '',
  ].join('');

function optionLines(options: OptionSpec[]): string[] {
  const width = Math.max(...options.map((option) => flag(option).length)) + 2;
  return options.map((option) => `  ${pad(flag(option), width)}${dim(option.description)}`);
}

/** `cova --help`: the commands in two groups, one line each, and where to find more. */
export function globalHelp(version: string): string {
  const width = Math.max(...commandSpecs.map((spec) => spec.name.length)) + 3;
  const line = (spec: CommandSpec) => `  ${c(pad(spec.name, width))}${spec.summary}`;
  return [
    banner(version),
    `${bold('Usage')}  cova ${dim('<command> [options]')}   ${dim('·')}   ${dim('without a command: COVA Studio (web app)')}`,
    '',
    bold('Commands'),
    ...commandSpecs.filter((spec) => spec.group === 'core').map(line),
    '',
    bold('More'),
    ...commandSpecs.filter((spec) => spec.group === 'more').map(line),
    '',
    bold('Options for every command'),
    ...optionLines(globalOptions),
    '',
    `${bold('Details')}    cova ${c('<command> --help')}   ${dim('e.g.')} cova run --help`,
    `${bold('New here?')}  ${c('cova docs start')} ${dim('– from zero to the first green test in 5 minutes')}`,
    '',
  ].join('\n');
}

/** `cova <command> --help`: usage, subcommands, options and examples of one command. */
export function commandHelp(spec: CommandSpec): string {
  const lines = [
    `${bold(`cova ${spec.name}`)} ${dim('–')} ${spec.summary}`,
    '',
    bold('Usage'),
    ...spec.usage.map((usage) => `  cova ${spec.name} ${dim(usage)}`),
  ];
  if (spec.subcommands?.length) {
    const width = Math.max(...spec.subcommands.map((sub) => sub.name.length)) + 3;
    lines.push('', bold('Subcommands'));
    lines.push(...spec.subcommands.map((sub) => `  ${c(pad(sub.name, width))}${sub.summary}`));
  }
  if (spec.options.length > 0) {
    lines.push('', bold('Options'), ...optionLines(spec.options));
  }
  lines.push(
    '',
    bold('Also'),
    ...optionLines(globalOptions.filter((option) => !['help', 'version'].includes(option.name))),
  );
  if (spec.examples.length > 0) {
    lines.push('', bold('Examples'), ...spec.examples.map((example) => `  ${dim('$')} ${example}`));
  }
  return `${lines.join('\n')}\n`;
}

/** One line for errors: `Usage: cova new stage <name> --base-url <url> …`. */
export function usageLine(spec: CommandSpec): string {
  return spec.usage.map((usage) => `cova ${spec.name} ${usage}`).join('  |  ');
}
