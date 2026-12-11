import { Faker, de, en, base } from '@faker-js/faker';

/**
 * Faker instance for realistic test data. Set `VOIGHT_SEED` to reproduce a failed run with the same data.
 */
export const testData = new Faker({ locale: [de, en, base] });

const seed = process.env.VOIGHT_SEED ? Number(process.env.VOIGHT_SEED) : undefined;
if (seed !== undefined && !Number.isNaN(seed)) {
  testData.seed(seed);
}

/** Unique, readable id for test data, e.g. `voight-1733839200000-x7k2`. */
export function uniqueId(prefix = 'voight'): string {
  return `${prefix}-${Date.now()}-${testData.string.alphanumeric(4).toLowerCase()}`;
}

/**
 * Base class for fluent test data builders with sensible defaults.
 *
 * @example
 * class BookingBuilder extends Builder<Booking> {
 *   protected defaults() { return { firstname: testData.person.firstName(), ... }; }
 * }
 * new BookingBuilder().with({ depositpaid: false }).build();
 */
export abstract class Builder<T extends object> {
  private overrides: Partial<T> = {};

  protected abstract defaults(): T;

  with(overrides: Partial<T>): this {
    this.overrides = { ...this.overrides, ...overrides };
    return this;
  }

  build(): T {
    return { ...this.defaults(), ...this.overrides };
  }

  buildMany(count: number): T[] {
    return Array.from({ length: count }, () => this.build());
  }
}
