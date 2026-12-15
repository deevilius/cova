import path from 'node:path';

import { CliError, didYouMean, ok } from '../output.js';
import { writeFile } from '../project.js';
import { specDirectory, specFile, type SpecKind, specKinds } from '../templates.js';

/** `cova new spec <kind> <name>` – creates `spec/<kind>/<name>.spec.ts` from a template. */
export function newSpec(root: string, kind: string, name: string, { force = false } = {}): string {
  if (!specKinds.includes(kind as SpecKind)) {
    throw new CliError(
      `Unknown spec kind "${kind}".${didYouMean(kind, specKinds)} Kinds: ${specKinds.join(', ')}`,
    );
  }
  if (!/^[a-z0-9][a-z0-9-_]*$/i.test(name)) {
    throw new CliError(
      `Spec names use letters, digits, dashes and underscores, e.g. "checkout". Got "${name}".`,
    );
  }

  const file = path.join(root, 'spec', specDirectory(kind as SpecKind), `${name}.spec.ts`);
  writeFile(file, specFile(kind as SpecKind, name), { force });
  ok(`Created ${path.relative(root, file)}`);
  return file;
}
