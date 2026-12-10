# API

Every actor can call the API of the environment with [Serenity/JS REST](https://serenity-js.org/api/rest/).
Relative URLs resolve against the `apiUrl` of the environment, and its `headers` are sent with every request.

```ts
import { Ensure, equals } from '@serenity-js/assertions';
import { GetRequest, LastResponse, PostRequest, Send } from '@serenity-js/rest';

await actor.attemptsTo(
  Send.a(PostRequest.to('booking').with(booking)),
  Ensure.that(LastResponse.status(), equals(200)),
  Send.a(GetRequest.to('booking/42')),
  Ensure.that(LastResponse.body<Booking>().firstname, equals('Jane')),
);
```

## Authentication

```ts
import { Authenticate } from '@comdirect-qa/tyrell-core';

Authenticate.withBasicAuthAs('admin'); // credentials of a role in the environment
Authenticate.withBearerToken(token);
Authenticate.withOAuth2ClientCredentials({
  tokenUrl: 'https://auth.example.com/oauth/token',
  clientId: 'tests',
  clientSecret: Environment.variable('clientSecret'),
});
```

## Contract checks

`matchesSchema` checks a response against a [Zod](https://zod.dev) schema:

```ts
import { matchesSchema } from '@comdirect-qa/tyrell-core';
import { z } from 'zod';

const BookingSchema = z.object({
  firstname: z.string(),
  lastname: z.string(),
  totalprice: z.number(),
  bookingdates: z.object({ checkin: z.iso.date(), checkout: z.iso.date() }),
});

await actor.attemptsTo(Ensure.that(LastResponse.body(), matchesSchema(BookingSchema)));
```

## Where API specs run

Specs in `spec/api/` run once per environment in the `<environment>-api` project, independent of the browser
selection. Every request and response is part of the report.
