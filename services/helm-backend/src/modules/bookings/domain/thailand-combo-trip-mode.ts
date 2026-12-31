import { z } from 'zod';
import {
  addDays,
  THAILAND_COMBO_MOCK_MOVE_LABEL,
  THAILAND_COMBO_UNCONFIRMED_RETURN_LABEL,
} from '../../planner/domain/thailand-combo';

const localTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const segmentFields = {
  nights: z.number().int().min(1).max(14),
  stayAreaSlug: z.string().trim().optional(),
};
const itinerarySchema = z.object({
  selectedCheckIn: z.string().date(),
  selectedCheckOut: z.string().date(),
  request: z.object({ segments: z.tuple([
    z.object({ ...segmentFields, destination: z.literal('bangkok') }),
    z.object({ ...segmentFields, destination: z.literal('phuket') }),
  ]) }),
  schedule: z.array(z.object({
    dayNumber: z.number().int().positive(),
    role: z.enum(['accommodation', 'experience', 'meal', 'rest', 'transfer']),
    label: z.string(),
    areaSlug: z.string().optional(),
    startLocal: localTime,
    endLocal: localTime,
  }).passthrough()).min(1),
}).passthrough();

/** Derive a traveler view from the booking's saved route without rewriting checkout history. */
export function thailandComboTripModeItinerary(raw: unknown) {
  const parsed = itinerarySchema.safeParse(raw);
  if (!parsed.success) return null;
  const { selectedCheckIn, selectedCheckOut, request: { segments: [bangkok, phuket] } } = parsed.data;
  const nights = bangkok.nights + phuket.nights;
  const moveDay = bangkok.nights + 1;
  if (nights > 14 || addDays(selectedCheckIn, nights) !== selectedCheckOut ||
      parsed.data.schedule.some((stop) => stop.dayNumber > nights + 1)) return null;

  const schedule = parsed.data.schedule.map((stop) =>
    // This exact marker identifies the old synthetic move. Observed flight times and other stops stay fixed.
    stop.role === 'transfer' && stop.label === THAILAND_COMBO_MOCK_MOVE_LABEL && stop.dayNumber === moveDay - 1
      ? { ...stop, dayNumber: moveDay } : stop,
  ).sort((a, b) => a.dayNumber - b.dayNumber || a.startLocal.localeCompare(b.startLocal));
  const lastDay = nights + 1;
  const hasReturn = schedule.some((stop) => {
    const label = stop.label.toLowerCase();
    return stop.dayNumber === lastDay &&
      (label.includes('return') || (label.includes('hkt') && label.includes('cai')));
  });
  if (!hasReturn) {
    schedule.push({
      dayNumber: lastDay,
      role: 'transfer',
      label: THAILAND_COMBO_UNCONFIRMED_RETURN_LABEL,
      startLocal: '18:00',
      endLocal: '00:00',
    });
    schedule.sort((a, b) => a.dayNumber - b.dayNumber || a.startLocal.localeCompare(b.startLocal));
  }

  const stayZone = (startDay: number, segment: typeof bangkok | typeof phuket) =>
    schedule.filter((stop) =>
      stop.dayNumber === startDay && stop.role === 'accommodation' && stop.areaSlug,
    ).at(-1)?.areaSlug || segment.stayAreaSlug || segment.destination;

  const bangkokZone = stayZone(1, bangkok);
  const phuketZone = stayZone(moveDay, phuket);
  const days = Array.from({ length: nights + 1 }, (_, offset) => {
    const dayNumber = offset + 1;
    const inBangkok = dayNumber < moveDay;
    return {
      dayNumber,
      date: addDays(selectedCheckIn, offset),
      city: inBangkok ? bangkok.destination : phuket.destination,
      zone: inBangkok ? bangkokZone : phuketZone,
      stops: schedule.filter((stop) => stop.dayNumber === dayNumber)
        .map(({ role, label, startLocal, endLocal }) => ({ role, label, startLocal, endLocal })),
    };
  });
  return { ...(raw as Record<string, unknown>), schedule, tripMode: { days, flexibleDays: [] } };
}
