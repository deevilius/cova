import { actorCalled, Cast, configure } from '@serenity-js/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Builder, CleanUp, ManageCleanup, testData, uniqueId } from '../src/data';

interface Booking {
  firstname: string;
  lastname: string;
  depositpaid: boolean;
  nights: number;
}

class BookingBuilder extends Builder<Booking> {
  protected defaults(): Booking {
    return {
      firstname: testData.person.firstName(),
      lastname: testData.person.lastName(),
      depositpaid: true,
      nights: testData.number.int({ min: 1, max: 14 }),
    };
  }
}

describe('uniqueId', () => {
  it('is readable and starts with the prefix', () => {
    expect(uniqueId()).toMatch(/^cova-\d{13}-[a-z0-9]{4}$/);
    expect(uniqueId('booking')).toMatch(/^booking-\d{13}-[a-z0-9]{4}$/);
  });

  it('differs between calls', () => {
    const ids = new Set(Array.from({ length: 50 }, () => uniqueId()));

    expect(ids.size).toBe(50);
  });
});

describe('testData', () => {
  const previous = process.env.COVA_SEED;
  afterEach(() => {
    if (previous === undefined) {
      delete process.env.COVA_SEED;
    } else {
      process.env.COVA_SEED = previous;
    }
    vi.resetModules();
  });

  async function freshTestData(seed: string | undefined) {
    if (seed === undefined) {
      delete process.env.COVA_SEED;
    } else {
      process.env.COVA_SEED = seed;
    }
    vi.resetModules();
    const module = await import('../src/data/TestData.js');
    return module.testData;
  }

  it('reproduces the same data with the same COVA_SEED', async () => {
    const first = await freshTestData('4711');
    const values = [first.person.fullName(), first.string.alphanumeric(10), first.number.int()];

    const second = await freshTestData('4711');

    expect([second.person.fullName(), second.string.alphanumeric(10), second.number.int()]).toEqual(values);
  });

  it('ignores a COVA_SEED that is not a number', async () => {
    const data = await freshTestData('not-a-number');

    expect(typeof data.person.firstName()).toBe('string');
  });
});

describe('Builder', () => {
  it('builds an object from the defaults', () => {
    const booking = new BookingBuilder().build();

    expect(booking.depositpaid).toBe(true);
    expect(booking.firstname).toEqual(expect.any(String));
    expect(booking.nights).toBeGreaterThanOrEqual(1);
    expect(booking.nights).toBeLessThanOrEqual(14);
  });

  it('lets overrides win and accumulates them', () => {
    const booking = new BookingBuilder().with({ depositpaid: false }).with({ nights: 3 }).build();

    expect(booking).toMatchObject({ depositpaid: false, nights: 3 });
  });

  it('lets a later override of the same field win', () => {
    expect(new BookingBuilder().with({ nights: 3 }).with({ nights: 5 }).build().nights).toBe(5);
  });

  it('creates fresh defaults for every object, keeping the overrides', () => {
    const builder = new BookingBuilder().with({ lastname: 'Muster' });
    const bookings = builder.buildMany(3);

    expect(bookings).toHaveLength(3);
    expect(bookings.every((booking) => booking.lastname === 'Muster')).toBe(true);
    expect(builder.buildMany(0)).toEqual([]);

    let created = 0;
    class CountingBuilder extends Builder<{ number: number }> {
      protected defaults() {
        created += 1;
        return { number: created };
      }
    }
    expect(new CountingBuilder().buildMany(3).map((item) => item.number)).toEqual([1, 2, 3]);
  });
});

describe('ManageCleanup', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
  });

  it('runs the clean-up steps in reverse order, waiting for each one', async () => {
    const order: string[] = [];
    const cleanup = ManageCleanup.withNoSteps();
    cleanup.register('delete customer', async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push('customer');
    });
    cleanup.register('delete booking', () => {
      order.push('booking');
    });

    await cleanup.discard();

    expect(order).toEqual(['booking', 'customer']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('runs every step only once', async () => {
    const step = vi.fn();
    const cleanup = ManageCleanup.withNoSteps();
    cleanup.register('delete booking', step);

    await cleanup.discard();
    await cleanup.discard();

    expect(step).toHaveBeenCalledTimes(1);
  });

  it('keeps going when a step fails and reports all failures', async () => {
    const step = vi.fn();
    const cleanup = ManageCleanup.withNoSteps();
    cleanup.register('first', step);
    cleanup.register('second', () => {
      throw new Error('404 Not Found');
    });
    cleanup.register('third', () => Promise.reject('timeout'));

    await expect(cleanup.discard()).resolves.toBeUndefined();

    expect(step).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0][0]);
    expect(message).toContain('2 clean-up step(s) failed');
    expect(message).toContain('second: 404 Not Found');
    expect(message).toContain('third: timeout');
  });

  it('does nothing without steps', async () => {
    await ManageCleanup.withNoSteps().discard();

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('CleanUp', () => {
  beforeEach(() => {
    configure({ crew: [], actors: Cast.where((actor) => actor.whoCan(ManageCleanup.withNoSteps())) });
  });

  it('describes the registered step', () => {
    expect(CleanUp.afterwards('delete booking 42', () => undefined).toString()).toBe(
      '#actor registers clean-up: delete booking 42',
    );
  });

  it('runs the registered steps only when the actor is dismissed, latest first', async () => {
    const order: string[] = [];
    const actor = actorCalled('Cleo');

    await actor.attemptsTo(
      CleanUp.afterwards('delete customer', () => order.push('customer')),
      CleanUp.afterwards('delete booking', () => order.push('booking')),
    );
    expect(order).toEqual([]);

    await actor.dismiss();

    expect(order).toEqual(['booking', 'customer']);
  });
});
