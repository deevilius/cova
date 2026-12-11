#!/usr/bin/env node
/* global console, process */
// Exports the complete repository (all branches and tags, full history) as a single Git bundle file,
// e.g. to move it to the work PC. Usage: npm run export-bundle [-- <output dir>]
//
// On the target machine:
//   git clone voight-<date>-<commit>.bundle voight
//   cd voight && git remote set-url origin <bitbucket url> && git push -u origin --all && git push origin --tags
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const root = git('rev-parse', '--show-toplevel');
const outputDir = path.resolve(process.argv[2] ?? path.join(root, 'dist-transfer'));

const dirty = git('status', '--porcelain');
if (dirty) {
  console.warn('! Uncommitted changes are NOT part of the bundle – commit them first:\n' + dirty + '\n');
}

const commit = git('rev-parse', '--short', 'HEAD');
const date = new Date().toISOString().slice(0, 10);
const file = path.join(outputDir, `voight-${date}-${commit}.bundle`);

mkdirSync(outputDir, { recursive: true });
execFileSync('git', ['bundle', 'create', file, '--all'], { cwd: root, stdio: 'inherit' });
execFileSync('git', ['bundle', 'verify', file], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });

const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
writeFileSync(`${file}.sha256`, `${sha256}  ${path.basename(file)}\n`);

console.log(`\n✔ ${file}`);
console.log(`  SHA-256 ${sha256}`);
console.log(`  branches: ${git('branch', '--format=%(refname:short)').split('\n').join(', ')}`);
console.log(`  tags:     ${git('tag').split('\n').filter(Boolean).join(', ') || '–'}`);
console.log('\nNext steps: docs/contributing/workstation-setup.md');
