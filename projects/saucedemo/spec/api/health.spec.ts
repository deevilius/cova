import { Ensure, isLessThan } from '@serenity-js/assertions';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';
import { describe, it } from '@comdirect-qa/voight-core';

describe('Health (API)', () => {
  it('responds', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      Send.a(GetRequest.to('/')),
      Ensure.that(LastResponse.status(), isLessThan(500)),
    );
  });
});
