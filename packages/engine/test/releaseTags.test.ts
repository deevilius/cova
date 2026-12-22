import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { finishRelease, finishSpec } from '../src/commands/releaseTags.js';

const spec = `describe('Orders', () => {
  it('places an order', { tag: [Tags.regression, Tags.next] }, async () => {});

  it.fixme(
    "shows the customer's fee",
    {
      tag: [
        Tags.next,
        Tags.smoke,
      ],
    },
    async () => {},
  );

  it('old order form', { tag: ['@regression', '@outgoing'] }, async () => {});
  it('stays', { tag: [Tags.regression] }, async () => {});
});
`;

describe('finishSpec', () => {
  it('removes @next and lists the outgoing tests with their line', () => {
    const result = finishSpec('spec/a.spec.ts', spec);
    expect(result.text).toContain("it('places an order', { tag: [Tags.regression] }");
    expect(result.text).not.toMatch(/next/);
    expect(result.text).toContain('Tags.smoke');
    expect(result.released).toEqual([
      { file: 'spec/a.spec.ts', line: 2, title: 'places an order' },
      { file: 'spec/a.spec.ts', line: 4, title: "shows the customer's fee" },
    ]);
    expect(result.outgoing).toEqual([{ file: 'spec/a.spec.ts', line: 15, title: 'old order form' }]);
    expect(result.leftovers).toEqual([]);
  });

  it.each([
    ["['@next', '@smoke']", "['@smoke']"],
    ["['@smoke', '@next', '@a11y']", "['@smoke', '@a11y']"],
    ['[Tags.next]', '[]'],
    ['Tags.next', '[]'],
    ["'@next'", '[]'],
    ["['@next-week']", "['@next-week']"],
  ])('turns the tags %s into %s', (before, after) => {
    expect(finishSpec('a', `it('x', { tag: ${before} }, f);`).text).toBe(`it('x', { tag: ${after} }, f);`);
  });

  it('reports @next where it cannot remove it', () => {
    const text = "const tag = ['@next'];\nit('new form @next', { tag }, f); // not @next-week\n";
    const result = finishSpec('a', text);
    expect(result.text).toBe(text);
    expect(result.leftovers.map(({ line }) => line)).toEqual([1, 2]);
  });
});

describe('finishRelease', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-release-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('writes the specs, except in a dry run', () => {
    expect(finishRelease(root)).toEqual({ released: [], outgoing: [], leftovers: [] });
    const file = path.join(root, 'spec', 'web', 'orders.spec.ts');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, spec);

    const planned = finishRelease(root, { dryRun: true });
    expect(planned.released[0]?.file).toBe('spec/web/orders.spec.ts');
    expect(fs.readFileSync(file, 'utf8')).toBe(spec);

    expect(finishRelease(root)).toEqual(planned);
    expect(fs.readFileSync(file, 'utf8')).not.toContain('next');
    expect(finishRelease(root).released).toEqual([]);
  });
});
