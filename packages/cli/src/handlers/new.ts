import fs from 'node:fs';
import path from 'node:path';

import { init } from '@comdirect-qa/cova-engine/commands/init.js';
import { newEnvironment } from '@comdirect-qa/cova-engine/commands/newEnvironment.js';
import { newSpec } from '@comdirect-qa/cova-engine/commands/newSpec.js';
import { actions } from '../interactive.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import {
  projectFiles,
  specDirectory,
  type SpecKind,
  specKinds,
} from '@comdirect-qa/cova-engine/templates.js';
import { answer, loadPrompts } from '@comdirect-qa/cova-engine/ui/prompts.js';
import { findWorkspace } from '@comdirect-qa/cova-engine/workspace.js';
import type { CommandHandler } from './context.js';

/** At a terminal: lists the files `--force` would overwrite and asks. Returns false when the person says no. */
export async function confirmOverwrite(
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

/** `cova new`: creates a project, a stage or a spec; without the required arguments at a terminal, the wizard. */
export const newCommand: CommandHandler = async ({
  subcommand: what,
  args,
  values,
  interactive,
  selection,
  project,
}) => {
  if (!what) {
    return actions.new(selection());
  }
  const [name, extra] = args.slice(1);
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
      throw new CliError('Usage: cova new stage <name> --base-url <url> [--api-url <url>] [--with-db]', 2);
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
};
