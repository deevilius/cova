#!/usr/bin/env node
/* global console, process */
// Exports the repository (full history of main and all tags) as a single Git bundle file, e.g. to move it to the
// work PC. Local work branches (feature/*, claude/* worktrees …) stay out unless asked for.
//
// Usage: npm run export-bundle [-- [<output dir>] [--branches <a,b>] [--all]]
//   --branches <a,b>  bundle these branches instead of main (tags are always included)
//   --all             bundle every local branch and tag
//
// On the target machine:
//   git clone --branch main cova-<date>-<commit>.bundle cova
//   cd cova && git remote set-url origin <bitbucket url> && git push -u origin --all && git push origin --tags
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const lines = (text) => text.split('\n').filter(Boolean);

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    branches: { type: 'string' },
    all: { type: 'boolean', default: false },
  },
});

const root = git('rev-parse', '--show-toplevel');
const outputDir = path.resolve(positionals[0] ?? path.join(root, 'dist-transfer'));

const dirty = git('status', '--porcelain');
if (dirty) {
  console.warn('! Uncommitted changes are NOT part of the bundle – commit them first:\n' + dirty + '\n');
}

const localBranches = lines(git('branch', '--format=%(refname:short)'));
const branches = values.all
  ? localBranches
  : (values.branches ?? 'main')
      .split(',')
      .map((branch) => branch.trim())
      .filter(Boolean);

const missing = branches.filter((branch) => !localBranches.includes(branch));
if (missing.length > 0) {
  console.error(`✖ Unknown branch(es): ${missing.join(', ')}. Local branches: ${localBranches.join(', ')}`);
  process.exit(1);
}

// a bundled branch behind its remote would carry an outdated state to the work PC
const behind = branches.flatMap((branch) => {
  let upstream;
  try {
    upstream = git('rev-parse', '--abbrev-ref', `${branch}@{upstream}`);
  } catch {
    return []; // no upstream configured
  }
  const count = Number(git('rev-list', '--count', `${branch}..${upstream}`));
  return count > 0 ? [`${branch} is ${count} commit(s) behind ${upstream}`] : [];
});
if (behind.length > 0) {
  console.error(
    `✖ ${behind.join('\n✖ ')}\n  Update first, e.g. git fetch origin main:main (or git pull on that branch).`,
  );
  process.exit(1);
}

// local branches with commits that are in none of the bundled branches – they would be lost on the work PC
const left = localBranches.filter(
  (branch) =>
    !branches.includes(branch) &&
    git('rev-list', '--count', branch, ...branches.map((bundled) => `^${bundled}`)) !== '0',
);
if (left.length > 0) {
  console.warn(
    `! Not bundled, with commits missing from ${branches.join(', ')}:\n` +
      left.map((branch) => `  ${branch}`).join('\n') +
      '\n  Merge them first, or add them with --branches / --all.\n',
  );
}

const tip = branches.includes('main') ? 'main' : branches[0];
const commit = git('rev-parse', '--short', tip);
const date = new Date().toISOString().slice(0, 10);
const file = path.join(outputDir, `cova-${date}-${commit}.bundle`);
const tags = lines(git('tag'));

mkdirSync(outputDir, { recursive: true });
execFileSync(
  'git',
  [
    'bundle',
    'create',
    file,
    ...branches.map((branch) => `refs/heads/${branch}`),
    ...(tags.length ? ['--tags'] : []),
  ],
  { cwd: root, stdio: 'inherit' },
);
execFileSync('git', ['bundle', 'verify', file], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });

const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
writeFileSync(`${file}.sha256`, `${sha256}  ${path.basename(file)}\n`);

console.log(`\n✔ ${file}`);
console.log(`  SHA-256 ${sha256}`);
console.log(`  branches: ${branches.join(', ')}`);
console.log(`  tags:     ${tags.join(', ') || '–'}`);
console.log(`\nOn the other computer: git clone --branch ${tip} ${path.basename(file)} cova`);
console.log('Next steps: docs/contributing/workstation-setup.md');
