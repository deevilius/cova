# Test data

## Generated data

`testData` is a [Faker](https://fakerjs.dev) instance (German and English locales). Set `VOIGHT_SEED` to reproduce
a run with the same data.

```ts
import { Builder, testData, uniqueId } from '@comdirect-qa/voight-core';

class BookingBuilder extends Builder<Booking> {
  protected defaults(): Booking {
    return {
      firstname: testData.person.firstName(),
      lastname: testData.person.lastName(),
      totalprice: testData.number.int({ min: 50, max: 2_000 }),
      depositpaid: testData.datatype.boolean(),
    };
  }
}

const booking = new BookingBuilder().with({ depositpaid: true }).build();
const reference = uniqueId('order'); // e.g. order-1733839200000-x7k2
```

## Clean-up

Register clean-up steps right after creating data. They run in reverse order when the test ends – also when it fails:

```ts
import { CleanUp } from '@comdirect-qa/voight-core';

await actor.attemptsTo(
  CreateBooking(booking),
  CleanUp.afterwards(`delete booking ${id}`, () => deleteBookingViaApi(id)), // any async function
);
```

Failing clean-up steps are logged as warnings and don't fail the test. For database data, prefer
[transactions with rollback](./database#transactions).
