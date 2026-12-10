import { z } from 'zod';

const clockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const timeWindowSchema = z.object({
  start: clockSchema,
  end: clockSchema,
});

const weekdaySchema = z.union([
  z.object({ closed: z.literal(true) }),
  z.object({ windows: z.array(timeWindowSchema).min(1).max(6) }),
]);

const weeklySchema = z.object({
  sun: weekdaySchema.optional(),
  mon: weekdaySchema.optional(),
  tue: weekdaySchema.optional(),
  wed: weekdaySchema.optional(),
  thu: weekdaySchema.optional(),
  fri: weekdaySchema.optional(),
  sat: weekdaySchema.optional(),
});

export const openingHoursPayloadSchema = z
  .object({
    daily: timeWindowSchema.nullable().optional(),
    weekly: weeklySchema.optional(),
  })
  .nullable()
  .optional();

export type OpeningHoursPayloadInput = z.infer<typeof openingHoursPayloadSchema>;