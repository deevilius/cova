import { Builder, testData } from '@comdirect-qa/tyrell-core';
import { z } from 'zod';

/** API contract of a booking in restful-booker. */
export const BookingSchema = z.object({
  firstname: z.string(),
  lastname: z.string(),
  totalprice: z.number(),
  depositpaid: z.boolean(),
  bookingdates: z.object({ checkin: z.iso.date(), checkout: z.iso.date() }),
  additionalneeds: z.string().optional(),
});

export type Booking = z.infer<typeof BookingSchema>;

export const CreatedBookingSchema = z.object({
  bookingid: z.number().int().positive(),
  booking: BookingSchema,
});

export class BookingBuilder extends Builder<Booking> {
  protected defaults(): Booking {
    const checkin = testData.date.soon({ days: 30 });
    const checkout = new Date(checkin.getTime() + testData.number.int({ min: 1, max: 14 }) * 86_400_000);
    return {
      firstname: testData.person.firstName(),
      lastname: testData.person.lastName(),
      totalprice: testData.number.int({ min: 50, max: 2_000 }),
      depositpaid: testData.datatype.boolean(),
      bookingdates: { checkin: isoDate(checkin), checkout: isoDate(checkout) },
      additionalneeds: testData.helpers.arrayElement(['Breakfast', 'Late checkout', 'Parking']),
    };
  }
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
