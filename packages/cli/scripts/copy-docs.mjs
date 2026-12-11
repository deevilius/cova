/* global console, process */
// Copies the built documentation (docs/.vitepress/dist) into the CLI package, so `voight docs` works offline
// wherever the CLI is installed. Run after `npm run docs:build`, before publishing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(packageDir, '..', '..', 'docs', '.vitepress', 'dist');
const target = path.join(packageDir, 'docs');

if (!fs.existsSync(path.join(source, 'index.html'))) {
  console.error(`No built documentation in ${source}. Run "npm run docs:build" first.`);
  process.exit(1);
}
fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(source, target, { recursive: true });
console.log(`Documentation copied to ${path.relative(process.cwd(), target) || target}`);
