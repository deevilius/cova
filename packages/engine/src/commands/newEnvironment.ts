import fs from 'node:fs';
import path from 'node:path';

import { CliError, info, ok } from '../output.js';
import { ENVIRONMENTS_DIR, ENVIRONMENTS_INDEX, identifier, writeFile } from '../project.js';
import { environmentFile, type EnvironmentOptions, environmentSecrets } from '../templates.js';
import { validateUrl } from './init.js';

const ENVIRONMENTS_ARRAY = /export const environments(\s*:[^=]+)?\s*=\s*\[([\s\S]*?)\]/;

/**
 * `cova new env <name>` – creates `environments/<name>.ts`, registers it in `environments/index.ts`
 * and documents its secrets in `.env.example`.
 */
export function newEnvironment(root: string, options: EnvironmentOptions & { force?: boolean }): void {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(options.name)) {
    throw new CliError(
      `Environment names use lowercase letters, digits and dashes, e.g. "staging-eu". Got "${options.name}".`,
    );
  }
  validateUrl(options.baseUrl, '--base-url');
  if (options.apiUrl) {
    validateUrl(options.apiUrl, '--api-url');
  }

  const index = path.join(root, ENVIRONMENTS_INDEX);
  if (fs.existsSync(index) && !ENVIRONMENTS_ARRAY.test(fs.readFileSync(index, 'utf8'))) {
    throw new CliError(
      `${ENVIRONMENTS_INDEX} has no list to add "${options.name}" to. ` +
        'Projects with an environment pattern know their environments by name, without a file: see "cova list --stages".',
    );
  }

  const file = path.join(root, ENVIRONMENTS_DIR, `${options.name}.ts`);
  writeFile(file, environmentFile(options), { force: options.force });
  ok(`Created ${path.relative(root, file)}`);

  if (registerEnvironment(path.join(root, ENVIRONMENTS_INDEX), options.name)) {
    ok(`Registered "${options.name}" in ${ENVIRONMENTS_INDEX}`);
  }

  const secrets = environmentSecrets(options);
  appendSecrets(path.join(root, '.env.example'), options.name, secrets);
  info(`Provide ${secrets.join(', ')} via CI secrets or a git-ignored .env.${options.name}`);
}

/** Adds an import and an array entry to environments/index.ts. Returns false if already registered. */
export function registerEnvironment(indexFile: string, name: string): boolean {
  const variable = identifier(name);
  const importLine = `import ${variable} from './${name}';`;

  if (!fs.existsSync(indexFile)) {
    fs.writeFileSync(indexFile, `${importLine}\n\nexport const environments = [${variable}];\n`);
    return true;
  }

  let source = fs.readFileSync(indexFile, 'utf8');
  if (source.includes(`from './${name}'`)) {
    return false;
  }

  const match = ENVIRONMENTS_ARRAY.exec(source);
  if (!match) {
    throw new CliError(
      `Can't register "${name}" automatically: ${indexFile} has no "export const environments = [...]". Add ${variable} by hand.`,
    );
  }

  const entries = match[2].trim().replace(/,\s*$/, '');
  const multiline = match[2].includes('\n');
  const updated = multiline
    ? `[\n  ${[
        ...entries
          .split(',')
          .map((entry) => entry.trim())
          .filter(Boolean),
        variable,
      ].join(',\n  ')},\n]`
    : `[${entries ? `${entries}, ` : ''}${variable}]`;
  source = source.replace(ENVIRONMENTS_ARRAY, (whole) => whole.replace(/\[[\s\S]*\]$/, updated));

  const imports = [...source.matchAll(/^import .*;$/gm)];
  const last = imports.at(-1);
  source =
    last && last.index !== undefined
      ? `${source.slice(0, last.index + last[0].length)}\n${importLine}${source.slice(last.index + last[0].length)}`
      : `${importLine}\n\n${source}`;

  fs.writeFileSync(indexFile, source);
  return true;
}

function appendSecrets(file: string, environmentName: string, secrets: string[]): void {
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const missing = secrets.filter((secret) => !new RegExp(`^${secret}=`, 'm').test(existing));
  if (missing.length === 0) {
    return;
  }
  const block = `\n# ${environmentName}\n${missing.map((secret) => `${secret}=`).join('\n')}\n`;
  fs.writeFileSync(file, `${existing.replace(/\n*$/, '\n')}${block}`);
}
