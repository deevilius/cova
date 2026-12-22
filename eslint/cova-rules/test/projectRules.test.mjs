import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import plugin from '../index.mjs';
import { projectRules } from '../projectRules.mjs';

let root;
const write = (file, content) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(
    path.join(root, file),
    `import { defineRules, standardTags } from '@comdirect-qa/cova-core/rules';\nexport default defineRules(${content});\n`,
  );
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-eslint-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('projectRules', () => {
  it('is the standard without cova.rules.ts: every rule an error', () => {
    const [block, ...rest] = projectRules(root, plugin);
    expect(rest).toEqual([]);
    expect(block.files).toEqual(['projects/**/*.{ts,mts,cts,js,mjs,cjs}']);
    expect(Object.keys(block.rules)).toEqual(Object.keys(plugin.configs.recommended.rules));
    expect(Object.values(block.rules).every((setting) => [setting].flat()[0] === 'error')).toBe(true);
  });

  it('takes levels and tags from the shared file and from a project', () => {
    write('cova.rules.ts', `{ rules: { 'cova/no-xpath': 'warning' } }`);
    write(
      'projects/shop/cova.rules.ts',
      `{ rules: { 'cova/no-only': 'off' }, tags: [...standardTags, '@x'] }`,
    );
    fs.mkdirSync(path.join(root, 'projects', 'other'));
    const [shared, shop, ...rest] = projectRules(root, plugin);
    expect(rest).toEqual([]);
    expect(shared.rules).toMatchObject({ 'cova/no-xpath': 'warn', 'cova/no-only': 'error' });
    expect(shop.files).toEqual(['projects/shop/**/*.{ts,mts,cts,js,mjs,cjs}']);
    expect(shop.rules).toMatchObject({ 'cova/no-xpath': 'warn', 'cova/no-only': 'off' });
    expect(shop.rules['cova/require-test-tag'][1].knownTags).toContain('@x');
  });

  it('keeps the rules that protect credentials and environments', () => {
    write('cova.rules.ts', `{ rules: { 'cova/no-hardcoded-credentials': 'off' } }`);
    expect(() => projectRules(root, plugin)).toThrow("can't be changed");
  });
});
