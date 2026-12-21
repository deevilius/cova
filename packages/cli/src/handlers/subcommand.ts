import { type CommandSpec } from '@comdirect-qa/cova-engine/commandSpec.js';
import { usageLine } from '../help.js';
import { CliError, didYouMean } from '@comdirect-qa/cova-engine/output.js';

/** The subcommand of `new`, `ai` and `confluence`, or an error with what exists. */
export function subcommand(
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
