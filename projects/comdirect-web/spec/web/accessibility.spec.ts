import { describe, EnsureAccessible, it, NavigateTo } from '@comdirect-qa/voight-core';
import { AcceptCookieConsent, Tags } from '@comdirect-qa/voight-comdirect';

/** BFSG: WCAG 2.1 AA, defaults from the "accessibility" section of the environment. */
describe('Website: accessibility', () => {
  it('home page has no serious violations', { tag: [Tags.a11y, Tags.prodSafe] }, async ({ actor }) => {
    await actor.attemptsTo(
      NavigateTo.homePage(),
      AcceptCookieConsent.ifShown(),
      EnsureAccessible.page({ minImpact: 'serious' }),
    );
  });
});
