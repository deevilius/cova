import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { checkQa, writeIndex } from '@comdirect-qa/cova-engine/commands/qa.js';
import type { QaProblem } from '@comdirect-qa/cova-engine/commands/frontMatter.js';
import { HttpError } from './http.js';

/** Text files Studio shows: the Markdown and YAML the agents write. */
const TEXT_FILES = /\.(md|markdown|ya?ml|feature|txt)$/i;

/** Pictures Studio shows inside a report, e.g. the screenshots in `qa/sessions/<session>/assets/`. */
const IMAGES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

/** Folders whose files are never served: Git's own data, installed packages, build output and secrets. */
const HIDDEN = new Set(['.git', 'node_modules', 'target', 'dist', 'coverage', '.husky']);

/** Largest file Studio shows or saves. */
export const MAX_FILE_BYTES = 1024 * 1024;

/** The test artefacts a tester may edit in Studio: Markdown in `qa/` of a project. */
export function isEditable(file: string): boolean {
  return /^projects\/[^/]+\/qa\/.+\.md$/i.test(file);
}

/** Content hash of a file – a save names the version it changed, so it never overwrites a newer one. */
export function hashOf(content: string | Buffer): string {
  return createHash('sha1').update(content).digest('hex');
}

/**
 * A repository-relative path, checked: forward slashes, no leading `./` or `/`, inside `root` (also after following
 * links), not in a hidden folder and not an `.env` file. Throws a 400/404 otherwise.
 */
export function resolveRepoFile(root: string, file: unknown): { relative: string; absolute: string } {
  if (typeof file !== 'string' || !file.trim()) {
    throw new HttpError(400, 'Name the file: ?path=projects/<project>/qa/….');
  }
  const relative = path.posix.normalize(file.trim().replaceAll('\\', '/')).replace(/^(\.\/)+/, '');
  if (
    relative.startsWith('/') ||
    relative.startsWith('../') ||
    relative === '..' ||
    /^[a-z]:/i.test(relative) ||
    relative.includes('\0')
  ) {
    throw new HttpError(400, 'Only files inside the repository can be opened.');
  }
  const segments = relative.split('/');
  if (segments.some((segment) => HIDDEN.has(segment)) || segments.some((s) => /^\.env(\.|$)/i.test(s))) {
    throw new HttpError(403, 'This file is not shown in Studio.');
  }
  const base = fs.realpathSync(root);
  const absolute = path.resolve(base, relative);
  if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
    throw new HttpError(404, `File not found: ${relative}`);
  }
  const real = fs.realpathSync(absolute);
  if (real !== base && !real.startsWith(base + path.sep)) {
    throw new HttpError(400, 'Only files inside the repository can be opened.');
  }
  if (fs.statSync(real).size > MAX_FILE_BYTES) {
    throw new HttpError(413, 'The file is too large to show here – open it in VS Code.');
  }
  return { relative, absolute: real };
}

/** A text file as Studio shows it. */
export interface RepoFile {
  path: string;
  content: string;
  hash: string;
  /** Whether Studio lets the tester edit it (Markdown in `qa/`). */
  editable: boolean;
}

/** Reads a Markdown or YAML file of the repository. */
export function readRepoFile(root: string, file: unknown): RepoFile {
  const { relative, absolute } = resolveRepoFile(root, file);
  if (!TEXT_FILES.test(relative)) {
    throw new HttpError(415, 'Studio shows Markdown and YAML files – open this one in VS Code.');
  }
  const content = fs.readFileSync(absolute, 'utf8');
  return { path: relative, content, hash: hashOf(content), editable: isEditable(relative) };
}

/** A picture of the repository and its content type. */
export function rawRepoFile(root: string, file: unknown): { absolute: string; type: string } {
  const { absolute, relative } = resolveRepoFile(root, file);
  const type = IMAGES[path.extname(relative).toLowerCase()];
  if (!type) {
    throw new HttpError(415, 'Only pictures (png, jpg, gif, webp) are served as files.');
  }
  return { absolute, type };
}

/** What a save answers: the new version and what `cova qa check` says about the file. */
export interface SavedFile {
  path: string;
  hash: string;
  problems: QaProblem[];
}

/**
 * Saves an edited test artefact. Only existing Markdown in `qa/` of a project; `baseHash` must name the version the
 * tester edited (409 otherwise – an agent or another tab changed it meanwhile). Keeps the file's line endings,
 * refreshes `qa/README.md` like `cova qa index` and returns the problems `cova qa check` finds in the file.
 */
export function saveRepoFile(root: string, file: unknown, content: unknown, baseHash: unknown): SavedFile {
  const { relative, absolute } = resolveRepoFile(root, file);
  if (!isEditable(relative)) {
    throw new HttpError(403, 'Only Markdown files in qa/ of a project can be edited in Studio.');
  }
  if (typeof content !== 'string') {
    throw new HttpError(400, '"content" is missing.');
  }
  if (Buffer.byteLength(content) > MAX_FILE_BYTES) {
    throw new HttpError(413, 'The text is too large.');
  }
  const current = fs.readFileSync(absolute, 'utf8');
  if (typeof baseHash !== 'string' || baseHash !== hashOf(current)) {
    throw new HttpError(409, 'The file changed while you edited it.', { hash: hashOf(current) });
  }
  const crlf = current.includes('\r\n');
  const text = crlf ? content.replace(/\r?\n/g, '\r\n') : content.replace(/\r\n/g, '\n');
  fs.writeFileSync(absolute, text);

  const [, project] = relative.split('/');
  const projectRoot = path.join(root, 'projects', project!);
  let problems: QaProblem[] = [];
  try {
    writeIndex(projectRoot, project!);
    const inProject = relative.slice(`projects/${project}/`.length);
    problems = checkQa(projectRoot, project!).filter((problem) => problem.file === inProject);
  } catch {
    // the check is a help, not a condition of saving
  }
  return { path: relative, hash: hashOf(text), problems };
}
