#!/usr/bin/env node
/* global console, process */
// Versions the COVA framework from conventional commits – nothing is published, the repository is the release.
//
//   npm run release              bump, write CHANGELOG.md, commit "chore(release): vX.Y.Z", tag vX.Y.Z
//   npm run release -- --dry-run show the next version and its changelog entry, change nothing
//
// Only commits that touch the framework (packages/*) count; changes to projects/*, docs or CI never make a release.
// feat → minor, fix/perf/revert → patch, breaking (`feat!:` or a "BREAKING CHANGE:" footer) → major (minor on 0.x).
// Other types (docs, test, refactor, chore, build, ci, style) don't make a release on their own.
import { execFileSync, execSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const FRAMEWORK_PATHS = ['packages/'];
export const TAG_PREFIX = 'v';

const SECTIONS = [
  ['breaking', 'Breaking changes'],
  ['feat', 'Features'],
  ['fix', 'Bug fixes'],
  ['perf', 'Performance'],
  ['revert', 'Reverts'],
];
const LEVELS = ['none', 'patch', 'minor', 'major'];
const CONVENTIONAL = /^(\w+)(?:\(([^)]+)\))?(!)?: (.+)$/;

/** Parses one commit; `undefined` for subjects that are not conventional (merge commits, old history). */
export function parseCommit({ hash, subject, body = '' }) {
  const match = CONVENTIONAL.exec(subject.trim());
  if (!match) {
    return undefined;
  }
  const [, type, scope, bang, description] = match;
  return {
    hash,
    type: type.toLowerCase(),
    scope,
    description,
    breaking: Boolean(bang) || /^BREAKING[ -]CHANGE: /m.test(body),
  };
}

/** The bump a list of parsed commits needs: none, patch, minor or major. */
export function bumpOf(commits) {
  let level = 0;
  for (const commit of commits) {
    if (commit.breaking) level = Math.max(level, 3);
    else if (commit.type === 'feat') level = Math.max(level, 2);
    else if (['fix', 'perf', 'revert'].includes(commit.type)) level = Math.max(level, 1);
  }
  return LEVELS[level];
}

/** Next semantic version; while on 0.x a breaking change only bumps the minor version. */
export function nextVersion(version, bump) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (bump === 'major' && major === 0) bump = 'minor';
  switch (bump) {
    case 'major':
      return `${major + 1}.0.0`;
    case 'minor':
      return `${major}.${minor + 1}.0`;
    case 'patch':
      return `${major}.${minor}.${patch + 1}`;
    default:
      return version;
  }
}

/** The changelog entry of a release: one section per kind of change. */
export function changelogEntry(version, date, commits) {
  const line = (commit) =>
    `- ${commit.scope ? `**${commit.scope}:** ` : ''}${commit.description} (${commit.hash.slice(0, 7)})`;
  const sections = SECTIONS.map(([kind, title]) => {
    const matching = commits.filter((commit) =>
      kind === 'breaking' ? commit.breaking : commit.type === kind && !commit.breaking,
    );
    return matching.length > 0 ? `### ${title}\n\n${matching.map(line).join('\n')}\n` : '';
  }).filter(Boolean);
  return `## ${version} (${date})\n\n${sections.join('\n')}`;
}

/** Puts an entry above the newest release in CHANGELOG.md (below the title and intro). */
export function insertEntry(changelog, entry) {
  const index = changelog.search(/^## /m);
  return index === -1
    ? `${changelog.trimEnd()}\n\n${entry}`
    : `${changelog.slice(0, index)}${entry}\n${changelog.slice(index)}`;
}

// ---------------------------------------------------------------------------------------------------------------

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

function frameworkPackages(root) {
  return readdirSync(path.join(root, 'packages'))
    .map((name) => path.join(root, 'packages', name, 'package.json'))
    .filter((file) => existsSync(file));
}

/** All package.json files of the workspace that may depend on the framework packages. */
function workspaceManifests(root) {
  const inDir = (dir) =>
    existsSync(path.join(root, dir))
      ? readdirSync(path.join(root, dir))
          .map((name) => path.join(root, dir, name, 'package.json'))
          .filter((file) => existsSync(file))
      : [];
  return [...inDir('packages'), ...inDir('projects'), path.join(root, 'docs', 'package.json')].filter(
    (file) => existsSync(file),
  );
}

function setVersions(root, names, version) {
  for (const file of workspaceManifests(root)) {
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    let changed = false;
    if (names.includes(manifest.name)) {
      manifest.version = version;
      changed = true;
    }
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
      for (const name of names) {
        const range = manifest[field]?.[name];
        if (range && /^\^?\d/.test(range)) {
          manifest[field][name] = `^${version}`;
          changed = true;
        }
      }
    }
    if (changed) {
      writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
    }
  }
}

function main() {
  const dryRun = process.argv.includes('--dry-run');
  const root = git('rev-parse', '--show-toplevel');
  const manifests = frameworkPackages(root).map((file) => JSON.parse(readFileSync(file, 'utf8')));
  const names = manifests.map((manifest) => manifest.name);
  const current = manifests[0].version;

  const lastTag = `${TAG_PREFIX}${current}`;
  if (!git('tag', '--list', lastTag)) {
    throw new Error(
      `Tag ${lastTag} of the current version is missing – create it on the commit of that release first.`,
    );
  }
  if (!dryRun && git('status', '--porcelain')) {
    throw new Error('Uncommitted changes – commit or stash them first.');
  }

  const log = git(
    'log',
    `${lastTag}..HEAD`,
    '--no-merges',
    '--format=%H%x1f%s%x1f%b%x1e',
    '--',
    ...FRAMEWORK_PATHS,
  );
  const commits = log
    .split('\x1e')
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [hash, subject, body] = record.split('\x1f');
      return parseCommit({ hash, subject, body });
    })
    .filter(Boolean);

  const bump = bumpOf(commits);
  if (bump === 'none') {
    console.log(
      `Nothing to release: no feat, fix, perf or breaking commits in ${FRAMEWORK_PATHS.join(', ')} since ${lastTag}.`,
    );
    return;
  }
  const version = nextVersion(current, bump);
  const date = new Date().toISOString().slice(0, 10);
  const entry = changelogEntry(version, date, commits);

  console.log(`${current} → ${version} (${bump})\n\n${entry}`);
  if (dryRun) {
    return;
  }

  const changelogFile = path.join(root, 'CHANGELOG.md');
  writeFileSync(changelogFile, insertEntry(readFileSync(changelogFile, 'utf8'), entry));
  setVersions(root, names, version);
  execSync('npm install --package-lock-only --no-audit --no-fund', { cwd: root, stdio: 'inherit' });
  git('add', '-A');
  git('commit', '-m', `chore(release): ${TAG_PREFIX}${version}`);
  git('tag', '-a', `${TAG_PREFIX}${version}`, '-m', `COVA ${version}`);
  console.log(`\nReleased ${TAG_PREFIX}${version}. Push it with: git push --follow-tags`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`✘ ${error.message}`);
    process.exitCode = 1;
  }
}
