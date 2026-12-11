import { Ensure, includes } from '@serenity-js/assertions';
import { Page } from '@serenity-js/web';
import { describe, it, NavigateTo } from '@comdirect-qa/voight-core';

describe('Login', () => {
  it('shows the home page', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      NavigateTo.homePage(),
      Ensure.that(Page.current().url().href, includes('http')),
    );
  });
});
