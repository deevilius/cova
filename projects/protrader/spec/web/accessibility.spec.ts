import { describe, EnsureAccessible, it, NavigateTo } from '@comdirect-qa/tyrell-core';
import { Tags } from '@comdirect-qa/tyrell-comdirect';

describe('Protrader: accessibility', () => {
  it('start page has no serious violations', { tag: [Tags.a11y, Tags.prodSafe] }, async ({ actor }) => {
    await actor.attemptsTo(NavigateTo.homePage(), EnsureAccessible.page({ minImpact: 'serious' }));
  });
});
