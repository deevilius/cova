#!/usr/bin/env node
/* global console, process */
// commit-msg hook: commit messages follow Conventional Commits, so `npm run release` can version the framework
// and write the changelog from them. Examples:
//   feat(cli): show the run context in the banner
//   fix(core): redact tokens in URLs
//   feat(core)!: passwords must be secret(…)
//   docs: explain stage reports
import { readFileSync } from 'node:fs';

export const TYPES = [
  'feat',
  'fix',
  'perf',
  'refactor',
  'docs',
  'test',
  'build',
  'ci',
  'chore',
  'style',
  'revert',
];
const PATTERN = new RegExp(`^(${TYPES.join('|')})(\\([\\w./,-]+\\))?!?: \\S`);
const EXEMPT = /^(Merge |Revert "|fixup! |squash! |amend! )/;

export function checkCommitMessage(message) {
  const subject = message.split('\n').find((line) => line.trim() && !line.startsWith('#')) ?? '';
  return EXEMPT.test(subject) || PATTERN.test(subject);
}

const file = process.argv[2];
if (file) {
  const message = readFileSync(file, 'utf8');
  if (!checkCommitMessage(message)) {
    console.error(
      [
        '✘ Commit message must follow Conventional Commits: <type>(<scope>)?: <description>',
        `  types: ${TYPES.join(', ')}  ·  breaking: "feat(core)!: …" or a "BREAKING CHANGE: …" footer`,
        '  e.g. "feat(cli): show the run context in the banner" – only feat, fix and perf in packages/* make a release.',
      ].join('\n'),
    );
    process.exitCode = 1;
  }
}
