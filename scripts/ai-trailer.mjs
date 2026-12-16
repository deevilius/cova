#!/usr/bin/env node
/* global console, process */
// Git hooks that mark AI-assisted commits – works with any git host (Bitbucket, GitHub, …):
//   prepare-commit-msg: adds "AI-Assisted: cova-<agent>" when a staged file was changed by a cova ai session
//   post-commit:        removes the committed files from the list of AI changes
// The list (target/ai-audit/pending.json, git-ignored) is written by cova ai at the end of a session.
// Plain JavaScript without a build, so the hooks work right after cloning.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TRAILER = 'AI-Assisted';
export const PENDING_FILE = path.join('target', 'ai-audit', 'pending.json');

/** @returns {{ version: 1, files: Record<string, string[]> }} */
export function readPending(root) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(root, PENDING_FILE), 'utf8'));
    return { version: 1, files: data && typeof data.files === 'object' ? data.files : {} };
  } catch {
    return { version: 1, files: {} };
  }
}

export function writePending(root, pending) {
  const file = path.join(root, PENDING_FILE);
  if (Object.keys(pending.files).length === 0) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(pending, null, 2)}\n`);
}

/** Adds the files an agent changed (paths from the repository root) to the list. */
export function recordAiChanges(root, agent, files) {
  if (files.length === 0) {
    return;
  }
  const pending = readPending(root);
  for (const file of files) {
    const agents = new Set(pending.files[file] ?? []);
    agents.add(agent);
    pending.files[file] = [...agents].sort();
  }
  writePending(root, pending);
}

/** The agents that changed any of `files`, sorted. */
export function agentsFor(pending, files) {
  return [...new Set(files.flatMap((file) => pending.files[file] ?? []))].sort();
}

/** The trailer values already in a commit message, e.g. ["cova-healer"]. */
export function existingTrailers(message) {
  return [...message.matchAll(new RegExp(`^${TRAILER}:\\s*(.+?)\\s*$`, 'gim'))].map((match) => match[1]);
}

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' });
}

function lines(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** prepare-commit-msg: `source` is git's second argument (message, template, merge, squash, commit). */
export function prepareCommitMessage(root, messageFile, source) {
  if (source === 'merge' || source === 'squash') {
    return [];
  }
  const pending = readPending(root);
  if (Object.keys(pending.files).length === 0) {
    return [];
  }
  const staged = lines(git(root, ['diff', '--cached', '--name-only']));
  const present = new Set(existingTrailers(fs.readFileSync(messageFile, 'utf8')));
  const agents = agentsFor(pending, staged).filter((agent) => !present.has(agent));
  for (const agent of agents) {
    git(root, ['interpret-trailers', '--in-place', '--trailer', `${TRAILER}: ${agent}`, messageFile]);
  }
  return agents;
}

/** post-commit: the committed files are no longer pending. */
export function afterCommit(root) {
  const pending = readPending(root);
  if (Object.keys(pending.files).length === 0) {
    return;
  }
  const committed = lines(git(root, ['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', 'HEAD']));
  for (const file of committed) {
    delete pending.files[file];
  }
  writePending(root, pending);
}

const [, script, hook, ...args] = process.argv;
if (script && path.resolve(script) === fileURLToPath(import.meta.url)) {
  const root = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
  try {
    if (hook === 'prepare-commit-msg') {
      const added = prepareCommitMessage(root, args[0], args[1]);
      if (added.length > 0) {
        console.log(
          `AI-assisted commit: added "${added.map((agent) => `${TRAILER}: ${agent}`).join('", "')}"`,
        );
      }
    } else if (hook === 'post-commit') {
      afterCommit(root);
    }
  } catch (error) {
    // the marking must never block a commit; the review shows unmarked AI changes through the audit log
    console.error(`ai-trailer: ${error instanceof Error ? error.message : String(error)}`);
  }
}
