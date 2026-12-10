import { Ensure, startsWith } from '@serenity-js/assertions';
import { Page } from '@serenity-js/web';
import { describe, Environment, it, NavigateTo } from '@comdirect-qa/tyrell-core';
import { AcceptCookieConsent, Tags } from '@comdirect-qa/tyrell-comdirect';

describe('Protrader: start page', () => {
  it('is reachable', { tag: [Tags.smoke, Tags.prodSafe] }, async ({ actor }) => {
    await actor.attemptsTo(
      NavigateTo.homePage(),
      AcceptCookieConsent.ifShown(),
      Ensure.that(Page.current().url().href, startsWith(Environment.url())),
    );
  });
});
