import { Ensure, equals } from '@serenity-js/assertions';
import {
  type Answerable,
  Check,
  d,
  Interaction,
  notes,
  type PerformsActivities,
  Question,
  Task,
} from '@serenity-js/core';
import { CallAnApi, DeleteRequest, LastResponse, PostRequest, Send } from '@serenity-js/rest';
import { Environment, ManageCleanup, UseEnvironment } from '@comdirect-qa/voight-core';

import type { Booking } from './Booking';

export interface BookingNotes {
  bookingId: number;
  authToken: string;
}

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };

/** Obtains an auth token for the admin of the environment and stores it in the actor's notes. */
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
 * Creates a booking via the API and remembers its id.
 * If the environment allows it, the booking is deleted after the test.
 */
export const CreateBooking = (booking: Answerable<Booking>) =>
  Task.where(
    d`#actor creates a booking ${booking}`,
    Send.a(PostRequest.to('booking').with(booking).using({ headers: JSON_HEADERS })),
    Ensure.that(LastResponse.status(), equals(200)),
    notes<BookingNotes>().set('bookingId', LastResponse.body<{ bookingid: number }>().bookingid),
    Check.whether(Environment.feature('bookingCleanup'), equals(true)).andIfSo(DeleteBookingAfterwards()),
  );

const DeleteBookingAfterwards = () =>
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
      });
    });
  });

/** Deletes a booking – a destructive operation, see the @destructive tag in the specs. */
export const DeleteBooking = (bookingId: Answerable<number>) =>
  Task.where(
    d`#actor deletes booking ${bookingId}`,
    ObtainAuthToken(),
    Interaction.where(d`#actor sends DELETE booking/${bookingId}`, async (actor) => {
      const id = await actor.answer(bookingId);
      const token = await actor.answer(notes<BookingNotes>().get('authToken'));
      await (actor as unknown as PerformsActivities).attemptsTo(
        Send.a(DeleteRequest.to(`booking/${id}`).using({ headers: { Cookie: `token=${token}` } })),
      );
    }),
  );
