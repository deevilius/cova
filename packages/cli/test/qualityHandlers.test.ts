import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Report } from '@comdirect-qa/cova-engine/quality/results.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The quality commands of the terminal: `cova octane push` and the release check of `cova qa check`.

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-quality-handlers-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const report = (status: 'expected' | 'unexpected' | 'flaky', caseId = 'SHOP-TC-0001'): Report => ({
  suites: [
    {
      specs: [
        {
          title: 'adds a product',
          file: 'web/cart.spec.ts',
          tests: [
            {
              status,
              annotations: [{ type: 'test-case', description: caseId }, { type: 'issue' }],
              results: [
                {
                  duration: 1200,
                  startTime: '2026-12-01T10:00:00Z',
                  ...(status === 'unexpected' ? { error: { message: 'Expected backpack\nat line 3' } } : {}),
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

/** Writes a release file as older versions of COVA Studio saved it. */
function writeReleaseFile(root: string, name: string, text: string): void {
  fs.mkdirSync(path.join(root, 'qa', 'releases'), { recursive: true });
  fs.writeFileSync(path.join(root, 'qa', 'releases', name), text);
}

describe('cova octane push', () => {
  const run = async (values: Record<string, unknown>, octane?: false) => {
    const { octaneCommand } = await import('../src/handlers/octane.js');
    const context = {
      values,
      firstStage: 'local',
      project: async () => ({ name: 'shop', root: dir, octane }),
    } as unknown as Parameters<typeof octaneCommand>[0];
    return octaneCommand(context);
  };
  const writeReport = (content: Report) => {
    fs.mkdirSync(path.join(dir, 'target', 'local'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'target', 'local', 'results.json'), JSON.stringify(content));
  };

  afterEach(() => vi.unstubAllEnvs());

  it('needs the results of the stage', async () => {
    await expect(run({})).rejects.toThrow(/target\/local\/results.json is missing/);
  });

  it('sends nothing of a project without Octane, even without results', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(await run({}, false)).toBe(0);
    expect(log.mock.calls.flat().join(' ')).toContain('shop is not connected to Octane');
  });

  it('sends nothing when no test names a case, and only from Jenkins', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('CI', '');
    writeReport({
      suites: [{ specs: [{ title: 't', file: 'a.spec.ts', tests: [{ status: 'expected' }] }] }],
    });
    expect(await run({})).toBe(0);
    writeReport(report('expected'));
    await expect(run({})).rejects.toThrow(/only from Jenkins/);
  });
});

describe('cova release finish', () => {
  it('shows a dry run, then removes @next and names the tests to delete', async () => {
    const { releaseCommand } = await import('../src/handlers/release.js');
    const output: string[] = [];
    const collect = (...args: unknown[]) => void output.push(args.join(' '));
    vi.spyOn(console, 'log').mockImplementation(collect);
    vi.spyOn(console, 'warn').mockImplementation(collect);
    const spec = path.join(dir, 'spec', 'web', 'orders.spec.ts');
    fs.mkdirSync(path.dirname(spec), { recursive: true });
    const text =
      "it('new', { tag: ['@smoke', '@next'] }, f);\nit('old', { tag: ['@smoke', '@outgoing'] }, f);\n";
    fs.writeFileSync(spec, text);
    const run = (values: Record<string, unknown>) =>
      releaseCommand({
        values,
        projects: async () => [{ name: 'shop', root: dir }],
      } as unknown as Parameters<typeof releaseCommand>[0]);

    expect(await run({ 'dry-run': true })).toBe(0);
    expect(fs.readFileSync(spec, 'utf8')).toBe(text);
    expect(output.join('\n')).toContain('nothing written');

    output.length = 0;
    expect(await run({})).toBe(0);
    expect(fs.readFileSync(spec, 'utf8')).toBe(text.replace(", '@next'", ''));
    expect(output.join('\n')).toContain('spec/web/orders.spec.ts:2 old – @outgoing, please delete');
    expect(output.join('\n')).toContain('pull request');
  });
});

describe('cova qa check of releases', () => {
  it('checks release files and the cases of their scope', async () => {
    const { checkReleases } = await import('../src/handlers/qa.js');
    const project = { name: 'shop', root: path.join(dir, 'projects', 'shop') };
    expect(checkReleases(dir, [project])).toEqual([]);
    writeReleaseFile(dir, '2026.12.yml', "type: release\nversion: '2026.12'\ncases: [SHOP-TC-0001]\n");
    expect(checkReleases(dir, [project])).toEqual([
      {
        level: 'error',
        file: 'qa/releases/2026.12.yml',
        message: 'cases not in any test library: SHOP-TC-0001',
      },
    ]);
  });
});
