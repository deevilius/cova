import { z } from 'zod';

/** RFC 9457 "problem details" error response – a common format; adjust to the real API. */
export const ProblemSchema = z.object({
  type: z.string().optional(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
});

export type Problem = z.infer<typeof ProblemSchema>;
