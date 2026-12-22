#!/usr/bin/env node
/* global console, process */
// pre-push hook: runs "npm run verify" (lint, format, build, qa check, typecheck, unit tests) before a push. A push
// that only changes test artefacts in projects/*/qa/ (reports, plans, library cases) – what testers push through
// COVA Studio's sync – runs only "npm run qa:check": nothing in it is built or tested.
// Decision: docs/decisions/0006-tester-sync.md
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ZERO = /^0+$/;

/** Whether a file is a test artefact that needs no build: Markdown, YAML or a picture in qa/ of a project. */
export function isTestArtefact(file) {
  return (
    /^projects\/[^/]+\/qa\/.+\.(md|ya?ml|png|jpe?g|gif|webp)$/i.test(file) ||
    /^projects\/[^/]+\/qa\/quarantine\.json$/.test(file)
  );
}

/** Whether the changed files of a push need the full verification. An empty push needs nothing. */
export function needsVerify(files) {
  return files.some((file) => !isTestArtefact(file));
}

/** The refs of a push as git hands them to the hook: `<local ref> <local sha> <remote ref> <remote sha>` per line. */
export function parsePushedRefs(stdin) {
  return stdin
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length === 4)
    .map(([localRef, localSha, remoteRef, remoteSha]) => ({ localRef, localSha, remoteRef, remoteSha }));
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

/** The files a pushed commit changes compared with where it left `main` (or with the remote ref). */
function changedFiles(ref, base) {
  if (ZERO.test(ref.localSha)) {
    return []; // a deleted branch
  }
  let from;
  try {
    from = git(['merge-base', ref.localSha, base]);
  } catch {
    from = ZERO.test(ref.remoteSha) ? undefined : ref.remoteSha;
  }
  if (!from) {
    return undefined; // unknown history: verify everything
  }
  return git(['diff', '--name-only', `${from}..${ref.localSha}`])
    .split('\n')
    .filter(Boolean);
}

function main() {
  const remote = process.argv[2] || 'origin';
  let base = `${remote}/main`;
  try {
    base = git(['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`]);
  } catch {
    // no remote HEAD: main
  }
  let stdin = '';
  try {
    stdin = readFileSync(0, 'utf8');
  } catch {
    // no refs on stdin
  }
  const files = [];
  for (const ref of parsePushedRefs(stdin)) {
    let changed;
    try {
      changed = changedFiles(ref, base);
    } catch {
      changed = undefined;
    }
    if (changed === undefined) {
      files.push('(unknown)');
    } else {
      files.push(...changed);
    }
  }
  // nothing beyond main (its commits were verified when they were pushed) or only test artefacts: check qa/ only
  const script = needsVerify(files) ? 'verify' : 'qa:check';
  if (script === 'qa:check') {
    console.log(
      `✔ Only test artefacts in qa/ (${files.length} files) – running npm run qa:check instead of verify.`,
    );
  }
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npm, ['run', script], { stdio: 'inherit', shell: process.platform === 'win32' });
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
