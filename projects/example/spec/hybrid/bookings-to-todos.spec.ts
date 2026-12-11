import { Ensure, equals } from '@serenity-js/assertions';
import { notes } from '@serenity-js/core';
import { describe, it } from '@comdirect-qa/voight-core';

import { BookingBuilder, type BookingNotes, CreateBooking } from '../../src/screenplay/bookings';
import { StartWithTodos, TodoList } from '../../src/screenplay/todos';

/**
 * Hybrid: set up state through the API (fast, reliable), verify through the UI.
 */
describe('Hybrid: API set-up, UI verification', () => {
  it('shows check-in todos for bookings created via the API', { tag: ['@regression'] }, async ({ actor }) => {
    const booking = new BookingBuilder().build();

    await actor.attemptsTo(CreateBooking(booking));
    const bookingId = await actor.answer(notes<BookingNotes>().get('bookingId'));
    const title = `Check in ${booking.firstname} ${booking.lastname} (booking ${bookingId})`;

    await actor.attemptsTo(
      StartWithTodos([{ id: String(bookingId), title, completed: false }]),
      Ensure.that(TodoList.itemTitles(), equals([title])),
    );
  });
});
