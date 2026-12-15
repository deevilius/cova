import { afterEach, describe, expect, it } from 'vitest';

import { isRunningOnCI } from '../src/config/ci';

describe('isRunningOnCI', () => {
  it('is false without a value, for false and for 0 (any case)', () => {
    expect(isRunningOnCI({})).toBe(false);
    for (const value of ['', ' ', 'false', 'False', 'FALSE', ' false ', '0']) {
      expect(isRunningOnCI({ CI: value }), JSON.stringify(value)).toBe(false);
    }
  });

  it('is true for any other value', () => {
    for (const value of ['true', '1', 'yes', 'gitlab']) {
      expect(isRunningOnCI({ CI: value }), value).toBe(true);
    }
  });

  describe('by default', () => {
    const previous = process.env.CI;
    afterEach(() => {
      if (previous === undefined) {
        delete process.env.CI;
      } else {
        process.env.CI = previous;
      }
    });

    it('reads the CI variable of the process', () => {
      process.env.CI = 'false';
      expect(isRunningOnCI()).toBe(false);

      process.env.CI = 'true';
      expect(isRunningOnCI()).toBe(true);

      delete process.env.CI;
      expect(isRunningOnCI()).toBe(false);
    });
  });
});
