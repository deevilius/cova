import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ensureBuild, isStudioStale, resolveViteBin, stalePackages } from '../bin/ensure-build.js';

const OLD = new Date('2026-01-01T10:00:00Z');
const NEW = new Date('2026-01-01T12:00:00Z');

let repo: string;
const cliRoot = () => join(repo, 'packages', 'cli');

function file(path: string, time: Date, content = '') {
  const full = join(repo, path);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
  utimesSync(full, time, time);
}

/** Two packages, both built after their last source change. */
function builtCheckout() {
  file(
    'tsconfig.build.json',
    OLD,
    JSON.stringify({
      references: [
        { path: 'packages/core/tsconfig.build.json' },
        { path: 'packages/cli/tsconfig.build.json' },
      ],
    }),
  );
  for (const name of ['core', 'cli']) {
    file(`packages/${name}/tsconfig.build.json`, OLD, '{}');
    file(`packages/${name}/src/nested/index.ts`, OLD);
    file(`packages/${name}/dist/.tsbuildinfo`, NEW);
  }
  file('packages/cli/dist/cli.js', NEW);
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'cova-ensure-build-'));
  builtCheckout();
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('stalePackages', () => {
  it('reports nothing when every dist is newer than its sources', () => {
    expect(stalePackages(repo)).toEqual([]);
  });

  it('reports a package whose source changed after the build, also in sub folders', () => {
    file('packages/core/src/nested/index.ts', new Date('2026-01-01T13:00:00Z'));
    expect(stalePackages(repo)).toEqual(['packages/core']);
  });

  it('reports a package whose build config changed or that was never built', () => {
    file('packages/core/tsconfig.build.json', new Date('2026-01-01T13:00:00Z'), '{}');
    rmSync(join(repo, 'packages/cli/dist/.tsbuildinfo'));
    expect(stalePackages(repo)).toEqual(['packages/core', 'packages/cli']);
  });
});

describe('ensureBuild', () => {
  it('does nothing when dist is up to date', () => {
    const build = vi.fn(() => 0);
    expect(ensureBuild(cliRoot(), { env: {}, build, log: vi.fn() })).toBe('up-to-date');
    expect(build).not.toHaveBeenCalled();
  });

  it('builds once from the repository root when sources changed', () => {
    file('packages/cli/src/cli.ts', new Date('2026-01-01T13:00:00Z'));
    const build = vi.fn(() => 0);
    const log = vi.fn();
    expect(ensureBuild(cliRoot(), { env: {}, build, log })).toBe('built');
    expect(build).toHaveBeenCalledWith(join(cliRoot(), '..', '..'));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('packages/cli'));
  });

  it('reports a failed build and says the previous build is used', () => {
    file('packages/cli/src/cli.ts', new Date('2026-01-01T13:00:00Z'));
    const log = vi.fn();
    expect(ensureBuild(cliRoot(), { env: {}, build: () => 2, log })).toBe('failed');
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('previous build'));
  });

  it('is skipped outside a source checkout and with COVA_SKIP_BUILD_CHECK=1', () => {
    const build = vi.fn(() => 0);
    rmSync(join(repo, 'packages/core/dist/.tsbuildinfo'));
    expect(ensureBuild(cliRoot(), { env: { COVA_SKIP_BUILD_CHECK: '1' }, build })).toBe('skipped');
    rmSync(join(repo, 'packages/cli/src'), { recursive: true });
    expect(ensureBuild(cliRoot(), { env: {}, build })).toBe('skipped');
    expect(build).not.toHaveBeenCalled();
  });
});

describe('the web app (packages/studio)', () => {
  function builtStudio() {
    file('packages/studio/package.json', OLD, '{}');
    file('packages/studio/index.html', OLD);
    file('packages/studio/src/App.tsx', OLD);
    file('packages/studio/dist/index.html', NEW);
  }

  it('is not stale without a studio package or when dist is newer than its sources', () => {
    expect(isStudioStale(repo)).toBe(false);
    builtStudio();
    expect(isStudioStale(repo)).toBe(false);
  });

  it('is stale when never built or a source changed', () => {
    builtStudio();
    file('packages/studio/src/screens/Home.tsx', new Date('2026-01-01T13:00:00Z'));
    expect(isStudioStale(repo)).toBe(true);
    rmSync(join(repo, 'packages/studio/dist'), { recursive: true });
    expect(isStudioStale(repo)).toBe(true);
  });

  it('builds only the web app when only it changed, and goes on when that fails', () => {
    builtStudio();
    file('packages/studio/index.html', new Date('2026-01-01T13:00:00Z'));
    const build = vi.fn(() => 0);
    const buildStudio = vi.fn(() => 1);
    const log = vi.fn();
    expect(ensureBuild(cliRoot(), { env: {}, build, buildStudio, log })).toBe('built');
    expect(build).not.toHaveBeenCalled();
    expect(buildStudio).toHaveBeenCalledWith(join(cliRoot(), '..', '..'));
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('previous build'));
  });
});

describe('resolveViteBin', () => {
  it('finds the vite script of the real studio package despite the "exports" of vite', () => {
    const studio = join(import.meta.dirname, '..', '..', 'studio');
    const bin = resolveViteBin(studio);
    expect(basename(bin)).toBe('vite.js');
    expect(existsSync(bin)).toBe(true);
  });
});
