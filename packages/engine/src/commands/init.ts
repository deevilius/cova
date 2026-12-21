import fs from 'node:fs';
import path from 'node:path';

import { CliError, dim, info, ok } from '../output.js';
import { writeFile } from '../project.js';
import { projectFiles } from '../templates.js';

export interface InitOptions {
  dir: string;
  name?: string;
  baseUrl?: string;
  apiUrl?: string;
  force?: boolean;
}

/** `cova new project <name>` – creates a new test project for an application under test. */
export function init(options: InitOptions): string[] {
  const root = path.resolve(options.dir);
  const packageName = options.name ?? path.basename(root);

  if (!/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/.test(packageName)) {
    throw new CliError(`"${packageName}" is not a valid npm package name. Pass one with --name.`);
  }
  if (fs.existsSync(root) && fs.readdirSync(root).length > 0 && !options.force) {
    throw new CliError(`${root} is not empty. Use --force to write into it anyway.`);
  }

  const baseUrl = options.baseUrl ?? 'https://example.com/';
  validateUrl(baseUrl, '--base-url');
  if (options.apiUrl) {
    validateUrl(options.apiUrl, '--api-url');
  }

  const files = projectFiles({
    packageName,
    projectName: path.basename(root),
    baseUrl,
    apiUrl: options.apiUrl,
  });
  for (const [file, content] of Object.entries(files)) {
    writeFile(path.join(root, file), content, { force: options.force });
  }

  ok(`Created COVA project ${packageName} in ${root}`);
  info('Next steps:');
  const relative = path.relative(process.cwd(), root) || '.';
  console.log(dim(`  cd ${relative}`));
  console.log(dim('  npm install'));
  console.log(dim('  npx playwright install chromium'));
  console.log(dim('  npx cova doctor'));
  console.log(dim('  npx cova run'));

  return Object.keys(files);
}

export function validateUrl(value: string, option: string): void {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error();
    }
  } catch {
    throw new CliError(`${option} must be an absolute http(s) URL, got "${value}"`);
  }
}
