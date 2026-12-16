import { Ensure, equals } from '@serenity-js/assertions';
import { type Answerable, d, Interaction, notes, q, Question, Task } from '@serenity-js/core';
import { CallAnApi, DeleteRequest, GetRequest, LastResponse, PostRequest, Send } from '@serenity-js/rest';
import { Environment, ManageCleanup, UseEnvironment } from '@comdirect-qa/cova-core';

import type { Booking } from './Booking';

/** What the actor remembers between the steps of a booking test. */
export interface BookingNotes {
  bookingId: number;
  authToken: string;
}

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };

/** Logs in as the `admin` of the environment and remembers the auth token. */
export const ObtainAuthToken = () =>
  Task.where(
    '#actor obtains an auth token',
    Send.a(
      PostRequest.to('auth')
        .with(
          Question.fromObject({
            username: Environment.username('admin'),
            password: Environment.password('admin'),
          }),
        )
        .using({ headers: JSON_HEADERS }),
    ),
    Ensure.that(LastResponse.status(), equals(200)),
    notes<BookingNotes>().set('authToken', LastResponse.body<{ token: string }>().token),
  );

/**
 * Creates a booking via the API and remembers its id. The booking is deleted again after the test, also when the
 * test fails.
 */
export const CreateBooking = (booking: Answerable<Booking>) =>
  Task.where(
    d`#actor creates a booking ${booking}`,
    Send.a(PostRequest.to('booking').with(booking).using({ headers: JSON_HEADERS })),
    Ensure.that(LastResponse.status(), equals(200)),
    notes<BookingNotes>().set('bookingId', LastResponse.body<{ bookingid: number }>().bookingid),
    DeleteBookingAfterTheTest(),
  );

/** Reads the booking remembered by {@link CreateBooking}. */
export const ReadCreatedBooking = () =>
  Task.where(
    '#actor reads the created booking',
    Send.a(
      GetRequest.to(q`booking/${notes<BookingNotes>().get('bookingId')}`).using({
        headers: { Accept: 'application/json' },
      }),
    ),
  );

/** Deletes the booking remembered by {@link CreateBooking} – a destructive operation that needs a token. */
export const DeleteCreatedBooking = () =>
  Task.where(
    '#actor deletes the created booking',
    ObtainAuthToken(),
    Send.a(
      DeleteRequest.to(q`booking/${notes<BookingNotes>().get('bookingId')}`).using(
        Question.fromObject({ headers: { Cookie: q`token=${notes<BookingNotes>().get('authToken')}` } }),
      ),
    ),
  );

/** Registers the deletion of the remembered booking as a clean-up step (404 if a test deleted it already). */
const DeleteBookingAfterTheTest = () =>
  Interaction.where('#actor schedules the deletion of the booking', async (actor) => {
    const bookingId = await actor.answer(notes<BookingNotes>().get('bookingId'));
    const api = CallAnApi.as(actor);
    const { username, password } = UseEnvironment.as(actor).credentials('admin');

    ManageCleanup.as(actor).register(`delete booking ${bookingId}`, async () => {
      const auth = await api.request({
        method: 'POST',
        url: 'auth',
        data: { username, password },
        headers: JSON_HEADERS,
      });
      await api.request({
        method: 'DELETE',
        url: `booking/${bookingId}`,
        headers: { Cookie: `token=${auth.data.token}` },
        validateStatus: (status) => status < 500,
      });
    });
  });
