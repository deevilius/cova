# Hybrid tests

Hybrid tests prepare state through the API – fast and reliable – and verify the result through the UI, or the other
way round. Since every actor has both abilities, this needs no extra set-up.

```ts
await actor.attemptsTo(CreateBooking(booking)); // API
const bookingId = await actor.answer(notes<BookingNotes>().get('bookingId'));

await actor.attemptsTo(
  StartWithTodos([{ id: String(bookingId), title: `Check in ${booking.firstname}`, completed: false }]),
  Ensure.that(TodoList.itemTitles(), equals([`Check in ${booking.firstname}`])), // UI
);
```

## Building blocks

| Building block                              | Description                                                                |
| ------------------------------------------- | -------------------------------------------------------------------------- |
| `SetLocalStorageItem.called(key).to(value)` | writes to the local storage of the current page (objects are JSON-encoded) |
| `AddCookie.with({ name, value, … })`        | adds a cookie to the browser, e.g. a session obtained via the API          |

Typical uses:

- log in via the API and hand the session cookie or token to the browser
- create test data via the API, check that the UI shows it
- perform an action in the UI, verify the result via the API or the [database](./database)

Hybrid specs live in `spec/hybrid/` and run in the browser projects.
