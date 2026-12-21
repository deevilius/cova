/* global console, process */
// Copies the built web app (packages/studio/dist) into the server package, so `cova app` works wherever COVA is
// installed – nothing is hosted. Run after `npm run build`, before publishing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(packageDir, '..', 'studio', 'dist');
const target = path.join(packageDir, 'studio');

if (!fs.existsSync(path.join(source, 'index.html'))) {
  console.error(`No built web app in ${source}. Run "npm run build" first.`);
  process.exit(1);
}
fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(source, target, { recursive: true, filter: (file) => !file.endsWith('.map') });
console.log(`COVA Studio copied to ${path.relative(process.cwd(), target) || target}`);
