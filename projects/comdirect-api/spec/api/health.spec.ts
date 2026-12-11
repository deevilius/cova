import { Ensure, isLessThan } from '@serenity-js/assertions';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';
import { describe, it } from '@comdirect-qa/voight-core';
import { Tags } from '@comdirect-qa/voight-comdirect';

// TODO(work PC): replace '/' with the health or status endpoint of the API
describe('API: health', () => {
  it('responds', { tag: [Tags.smoke, Tags.prodSafe] }, async ({ actor }) => {
    await actor.attemptsTo(Send.a(GetRequest.to('/')), Ensure.that(LastResponse.status(), isLessThan(500)));
  });
});
