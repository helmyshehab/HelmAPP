import {
  addLocalMinutes,
  subtractLocalMinutes,
} from './quotes/compose-all-in-estimate';
import type { AllInFlightQuote, AllInTransferQuote } from './quotes/mock-all-in-quotes.v1';
import type { PlannerLimitation, PlannerScheduleStop } from './types';

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseHm(hm: string): number {
  const [h, m] = hm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/**
 * Ensure day-1 activities start after arrival + transfer buffer, and last-day
 * activities end before departure − transfer buffer.
 */
export function validateFlightWindows(args: {
  nights: number;
  schedule: PlannerScheduleStop[];
  flight: AllInFlightQuote | null;
  transfer: AllInTransferQuote | null;
}): { ok: boolean; limitations: PlannerLimitation[] } {
  const limitations: PlannerLimitation[] = [];
  const { flight, transfer, nights, schedule } = args;
  if (!flight) return { ok: true, limitations };

  const transferMinutes = transfer?.durationMinutes ?? flight.transferBufferMinutes;
  const earliestDay1 = addLocalMinutes(
    flight.arriveLocal,
    transferMinutes + flight.transferBufferMinutes,
  );
  const latestLastDay = subtractLocalMinutes(
    flight.departLocal,
    transferMinutes + flight.transferBufferMinutes,
  );

  if (!TIME_RE.test(earliestDay1) || !TIME_RE.test(latestLastDay)) {
    limitations.push({
      code: 'invalid_flight_window',
      message: 'Synthetic flight arrival/departure times are malformed',
      field: 'schedule',
    });
    return { ok: false, limitations };
  }

  if (parseHm(latestLastDay) <= parseHm(earliestDay1) && nights <= 1) {
    // Still validate individually; short stays may fail below.
  }

  for (const stop of schedule) {
    if (stop.role === 'accommodation') continue;
    if (!TIME_RE.test(stop.startLocal) || !TIME_RE.test(stop.endLocal)) continue;

    if (stop.dayNumber === 1 && parseHm(stop.startLocal) < parseHm(earliestDay1)) {
      limitations.push({
        code: 'arrival_timing_conflict',
        message: `Stop "${stop.label}" starts at ${stop.startLocal} before travelers can arrive (${earliestDay1} after flight + transfer)`,
        field: 'schedule',
      });
    }

    if (
      stop.dayNumber === nights &&
      parseHm(stop.endLocal) > parseHm(latestLastDay)
    ) {
      limitations.push({
        code: 'departure_timing_conflict',
        message: `Stop "${stop.label}" ends at ${stop.endLocal} after the latest departure window (${latestLastDay})`,
        field: 'schedule',
      });
    }
  }

  return { ok: limitations.length === 0, limitations };
}
