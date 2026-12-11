import { describe, EnsureAccessible, it, NavigateTo } from '@comdirect-qa/voight-core';

/** Accessibility checks (axe-core). Defaults come from the "accessibility" section of the environment. */
describe('Accessibility', () => {
  it('has no serious accessibility violations on the home page', { tag: ['@a11y'] }, async ({ actor }) => {
    await actor.attemptsTo(NavigateTo.homePage(), EnsureAccessible.page({ minImpact: 'serious' }));
  });
});
