import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  defineCovaConfig,
  defineEnvironment,
  isQuarantined,
  parseQuarantine,
  quarantinePattern,
} from '../src';

const entry = (test: string, until = '2099-01-31') => ({ test, reason: 'late badge', until });
const CART = 'spec/web/shop/cart/cart.spec.ts#adds a product (twice)';

describe('quarantine', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-quarantine-'));
    fs.mkdirSync(path.join(root, 'qa'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const config = (excludeTags: string[] = []) =>
    defineCovaConfig({
      rootDir: root,
      environments: [
        defineEnvironment({ ai: 'auto', name: 'int', baseUrl: 'https://int.example.test', excludeTags }),
      ],
    });
  const write = (value: unknown) =>
    fs.writeFileSync(path.join(root, 'qa', 'quarantine.json'), JSON.stringify(value));

  it('matches a test by file and title, in every browser, whatever its describe blocks and tags', () => {
    const pattern = quarantinePattern([entry(CART)])!;
    expect(pattern.test('int-chromium web/shop/cart/cart.spec.ts Cart adds a product (twice) @smoke')).toBe(
      true,
    );
    expect(pattern.test('int-firefox web\\shop\\cart\\cart.spec.ts adds a product (twice)')).toBe(true);
    expect(pattern.test('int-chromium web/shop/cart/cart.spec.ts Cart adds a product (twice) again')).toBe(
      false,
    );
    expect(pattern.test('int-chromium web/shop/cart/cart.spec.ts Cart never adds a product')).toBe(false);
    expect(pattern.test('int-chromium web/shop/cart/other.spec.ts adds a product (twice)')).toBe(false);
    expect(quarantinePattern([])).toBeUndefined();
  });

  it('holds up to its last day', () => {
    const now = new Date('2026-06-30T20:00:00Z');
    expect(isQuarantined(entry(CART, '2026-06-30'), now)).toBe(true);
    expect(isQuarantined(entry(CART, '2026-06-29'), now)).toBe(false);
  });

  it('refuses a broken file instead of ignoring it', () => {
    expect(() => parseQuarantine('{')).toThrow('not valid JSON');
    expect(() => parseQuarantine('{}')).toThrow('must be a list');
    for (const wrong of [
      null,
      { ...entry(CART), reason: ' ' },
      entry('cart'),
      entry(CART, 'soon'),
      entry(CART, '2026-13-41'),
    ]) {
      expect(() => parseQuarantine(JSON.stringify([wrong]))).toThrow('entry 1 needs test');
    }
    write([{ test: CART }]);
    expect(() => config()).toThrow('entry 1 needs test');
  });

  it('leaves the tests out of the run, next to the tags the stage excludes', () => {
    write([entry(CART), entry('spec/web/old.spec.ts#ended', '2020-01-01')]);
    const patterns = config(['@slow']).projects![0]!.grepInvert as RegExp[];
    const out = (title: string) => patterns.some((pattern) => pattern.test(title));
    expect(out('int-chromium web/shop/cart/cart.spec.ts adds a product (twice)')).toBe(true);
    expect(out('int-chromium web/other.spec.ts x @slow')).toBe(true);
    expect(out('int-chromium web/old.spec.ts ended')).toBe(false);
    vi.stubEnv('COVA_QUARANTINE', 'off');
    expect(config().projects![0]!.grepInvert).toBeUndefined();
  });
});
