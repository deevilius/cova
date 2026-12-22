import { resolveEnvironment, UseEnvironment } from '@comdirect-qa/cova-core';
import { actorCalled } from '@serenity-js/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { comdirectEnvironment, mockedTan, Tan, TAN_PATTERN_VARIABLE } from '../src';

const testStage = { name: 'test21', production: false };

describe('mocked TAN', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('fills the pattern with digits', () => {
    expect(mockedTan(testStage, () => '99##-#')).toMatch(/^99\d\d-\d$/);
    expect(mockedTan(testStage, () => '123456')).toBe('123456');
  });

  it('says where the pattern belongs when it is missing', () => {
    expect(() => mockedTan(testStage, () => undefined)).toThrow(/COVA_TAN_PATTERN in COVA Studio/);
  });

  it('refuses in production, before it looks for the pattern', () => {
    const setting = vi.fn(() => '123456');
    expect(() => mockedTan({ name: 'prod', production: true }, setting)).toThrow(/no mocked TANs/);
    expect(setting).not.toHaveBeenCalled();
  });

  it('answers an actor, and hides the TAN in the report', async () => {
    vi.stubEnv(TAN_PATTERN_VARIABLE, '424242');
    const environment = resolveEnvironment(
      comdirectEnvironment({ stage: 'test', baseUrl: 'https://web.test.placeholder.invalid/' }),
      {},
    );
    const actor = actorCalled('Tina').whoCan(UseEnvironment.of(environment));
    expect(await actor.answer(Tan.mocked())).toBe('424242');
    expect(String(Tan.mocked())).not.toContain('424242');
  });
});
