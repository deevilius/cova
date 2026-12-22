import { Ensure, equals } from '@serenity-js/assertions';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';
import { describe, it, matchesSchema } from '@comdirect-qa/cova-core';

import {
  BookingBuilder,
  BookingSchema,
  CreateBooking,
  CreatedBookingSchema,
  DeleteCreatedBooking,
  ReadCreatedBooking,
} from '../../../../src/screenplay/booking/bookings';

describe('Bookings API', () => {
  it('reports that it is up and running', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(Send.a(GetRequest.to('ping')), Ensure.that(LastResponse.status(), equals(201)));
  });

  it(
    'stores a new booking exactly as it was sent',
    { tag: ['@regression', '@destructive'] },
    async ({ actor }) => {
      const booking = new BookingBuilder().with({ depositpaid: true }).build();

      await actor.attemptsTo(
        CreateBooking(booking),
        Ensure.that(LastResponse.body(), matchesSchema(CreatedBookingSchema)),

        ReadCreatedBooking(),
        Ensure.that(LastResponse.status(), equals(200)),
        Ensure.that(LastResponse.body(), matchesSchema(BookingSchema)),
        Ensure.that(LastResponse.body(), equals(booking)),
      );
    },
  );

  it('lets an admin delete a booking', { tag: ['@regression', '@destructive'] }, async ({ actor }) => {
    await actor.attemptsTo(
      CreateBooking(new BookingBuilder().build()),
      DeleteCreatedBooking(),
      Ensure.that(LastResponse.status(), equals(201)),

      ReadCreatedBooking(),
      Ensure.that(LastResponse.status(), equals(404)),
    );
  });
});
