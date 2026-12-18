import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  hashOf,
  isEditable,
  rawRepoFile,
  readRepoFile,
  resolveRepoFile,
  saveRepoFile,
} from '../src/server/files.js';
import { HttpError } from '../src/server/http.js';

let root: string;
const report = 'projects/demo/qa/sessions/2026-12-18-menu/report.md';

function write(file: string, content: string | Buffer): void {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function status(action: () => unknown): number | undefined {
  try {
    action();
  } catch (error) {
    return error instanceof HttpError ? error.status : -1;
  }
  return undefined;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-files-'));
  write(
    report,
    '---\ntitle: Menu\ndate: 2026-12-18\narea: menu\nstatus: open\ncharter: Explore the menu\n---\n\n# Menu\n\n![shot](assets/a.png)\n',
  );
  write('projects/demo/qa/sessions/2026-12-18-menu/assets/a.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  write('docs/guide/studio.md', '# Studio\n');
  write('projects/demo/.env.test', 'PASSWORD=secret\n');
  write('.git/config', '[core]\n');
  write('projects/demo/spec/web/cart.spec.ts', 'test()\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('the files Studio shows', () => {
  it('reads Markdown with its version and whether it may be edited', () => {
    const file = readRepoFile(root, `./${report.replaceAll('/', '\\')}`);
    expect(file.path).toBe(report);
    expect(file.editable).toBe(true);
    expect(file.hash).toBe(hashOf(file.content));
    expect(readRepoFile(root, 'docs/guide/studio.md').editable).toBe(false);
  });

  it('never leaves the repository or shows secrets and Git internals', () => {
    expect(status(() => resolveRepoFile(root, '../outside.md'))).toBe(400);
    expect(status(() => resolveRepoFile(root, 'projects/../../x.md'))).toBe(400);
    expect(status(() => resolveRepoFile(root, '/etc/passwd'))).toBe(400);
    expect(status(() => resolveRepoFile(root, 'C:/Windows/win.ini'))).toBe(400);
    expect(status(() => resolveRepoFile(root, '.git/config'))).toBe(403);
    expect(status(() => resolveRepoFile(root, 'projects/demo/.env.test'))).toBe(403);
    expect(status(() => resolveRepoFile(root, 'projects/demo/missing.md'))).toBe(404);
    expect(status(() => resolveRepoFile(root, ''))).toBe(400);
    expect(status(() => readRepoFile(root, 'projects/demo/spec/web/cart.spec.ts'))).toBe(415);
  });

  it('does not follow a link out of the repository', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-outside-'));
    fs.writeFileSync(path.join(outside, 'secret.md'), '# secret');
    try {
      try {
        fs.symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'docs', 'link.md'));
      } catch {
        return; // no permission to create links (Windows without developer mode)
      }
      expect(status(() => readRepoFile(root, 'docs/link.md'))).toBe(400);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it('serves pictures only', () => {
    expect(rawRepoFile(root, 'projects/demo/qa/sessions/2026-12-18-menu/assets/a.png').type).toBe(
      'image/png',
    );
    expect(status(() => rawRepoFile(root, report))).toBe(415);
  });

  it('edits only Markdown in qa/ of a project', () => {
    expect(isEditable(report)).toBe(true);
    expect(isEditable('projects/demo/qa/library/login/DEMO-TC-0001.md')).toBe(true);
    expect(isEditable('projects/demo/qa/pages/test/login.yml')).toBe(false);
    expect(isEditable('docs/guide/studio.md')).toBe(false);
    expect(isEditable('projects/demo/README.md')).toBe(false);
  });
});

describe('saving an edited file', () => {
  it('writes it, refreshes the qa index and returns the new version', () => {
    const { content, hash } = readRepoFile(root, report);
    const saved = saveRepoFile(root, report, content.replace('# Menu', '# Menu (checked)'), hash);
    expect(fs.readFileSync(path.join(root, report), 'utf8')).toContain('# Menu (checked)');
    expect(saved.hash).toBe(hashOf(fs.readFileSync(path.join(root, report), 'utf8')));
    expect(fs.readFileSync(path.join(root, 'projects/demo/qa/README.md'), 'utf8')).toContain('Menu');
    expect(Array.isArray(saved.problems)).toBe(true);
  });

  it('keeps the line endings of the file', () => {
    write(report, '# A\r\n\r\ntext\r\n');
    const { hash } = readRepoFile(root, report);
    saveRepoFile(root, report, '# B\n\ntext\n', hash);
    expect(fs.readFileSync(path.join(root, report), 'utf8')).toBe('# B\r\n\r\ntext\r\n');
  });

  it('refuses a stale version, read-only files and missing text', () => {
    const { content } = readRepoFile(root, report);
    expect(status(() => saveRepoFile(root, report, content, 'old'))).toBe(409);
    expect(status(() => saveRepoFile(root, 'docs/guide/studio.md', '# x', hashOf('# Studio\n')))).toBe(403);
    expect(status(() => saveRepoFile(root, report, undefined, hashOf(content)))).toBe(400);
  });
});

describe('pre-push hook (scripts/pre-push.mjs)', () => {
  const script = path.resolve(import.meta.dirname, '../../../scripts/pre-push.mjs');

  it('verifies everything unless a push only changes test artefacts in qa/', async () => {
    const hook = (await import(pathToFileURL(script).href)) as {
      needsVerify: (files: string[]) => boolean;
      parsePushedRefs: (stdin: string) => Array<Record<string, string>>;
    };
    expect(
      hook.needsVerify([report, 'projects/demo/qa/README.md', 'projects/demo/qa/pages/test/a.yml']),
    ).toBe(false);
    expect(hook.needsVerify([])).toBe(false);
    expect(hook.needsVerify([report, 'projects/demo/spec/web/cart.spec.ts'])).toBe(true);
    expect(hook.needsVerify(['packages/cli/src/index.ts'])).toBe(true);
    expect(hook.needsVerify(['projects/demo/qa/notes.ts'])).toBe(true);
    expect(hook.needsVerify(['(unknown)'])).toBe(true);
    expect(hook.parsePushedRefs('refs/heads/tester/jane abc refs/heads/tester/jane 000\n\n')).toEqual([
      {
        localRef: 'refs/heads/tester/jane',
        localSha: 'abc',
        remoteRef: 'refs/heads/tester/jane',
        remoteSha: '000',
      },
    ]);
  });
});
