import { type CommandSpec } from '../commandSpec';
import { usageLine } from '../help';
import { CliError, didYouMean } from '../output';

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
