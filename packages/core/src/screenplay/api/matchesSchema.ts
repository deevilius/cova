import { Expectation } from '@serenity-js/core';
import type { z } from 'zod';

/**
 * Expectation that the actual value satisfies a Zod schema – ideal for API contract checks.
 *
 * @example
 * Ensure.that(LastResponse.body(), matchesSchema(BookingSchema))
 */
export const matchesSchema = Expectation.define(
  'matchesSchema',
  'match schema',
  (actual: unknown, schema: z.ZodType) => schema.safeParse(actual).success,
);
