import { Ensure, equals, isGreaterThan } from '@serenity-js/assertions';
import { notes, q } from '@serenity-js/core';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';
import { describe, it, matchesSchema } from '@comdirect-qa/tyrell-core';

import {
  BookingBuilder,
  type BookingNotes,
  BookingSchema,
  CreateBooking,
  CreatedBookingSchema,
  DeleteBooking,
} from '../../src/screenplay/bookings';

describe('Bookings API', () => {
  it('is up and running', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(Send.a(GetRequest.to('ping')), Ensure.that(LastResponse.status(), equals(201)));
  });

  it('creates a booking that fulfils the contract', { tag: ['@regression'] }, async ({ actor }) => {
    const booking = new BookingBuilder().with({ depositpaid: true }).build();

    await actor.attemptsTo(
      CreateBooking(booking),
      Ensure.that(LastResponse.body(), matchesSchema(CreatedBookingSchema)),
      Ensure.that(notes<BookingNotes>().get('bookingId'), isGreaterThan(0)),

      Send.a(
        GetRequest.to(q`booking/${notes<BookingNotes>().get('bookingId')}`).using({
          headers: { Accept: 'application/json' },
        }),
      ),
      Ensure.that(LastResponse.status(), equals(200)),
      Ensure.that(LastResponse.body(), matchesSchema(BookingSchema)),
      Ensure.that(LastResponse.body<typeof booking>().firstname, equals(booking.firstname)),
    );
  });

  it('deletes a booking', { tag: ['@regression', '@destructive'] }, async ({ actor }) => {
    await actor.attemptsTo(
      CreateBooking(new BookingBuilder().build()),
      DeleteBooking(notes<BookingNotes>().get('bookingId')),
      Ensure.that(LastResponse.status(), equals(201)),
    );
  });
});
