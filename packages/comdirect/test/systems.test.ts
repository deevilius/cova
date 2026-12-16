import { describe, expect, it } from 'vitest';

import { stages, systems, systemUrl } from '../src';

describe('systemUrl', () => {
  it('returns the address of a system in a stage', () => {
    expect(systemUrl('protrader', 'test')).toBe(systems.protrader.test);
  });

  it('has a valid https address for every system and stage', () => {
    for (const system of Object.keys(systems) as Array<keyof typeof systems>) {
      for (const stage of stages) {
        expect(new URL(systemUrl(system, stage)).protocol).toBe('https:');
      }
    }
  });

  it('names the known systems for an unknown one', () => {
    expect(() => systemUrl('unknown' as never, 'test')).toThrow(
      /Known: comdirect-web, comdirect-api, protrader/,
    );
  });
});
