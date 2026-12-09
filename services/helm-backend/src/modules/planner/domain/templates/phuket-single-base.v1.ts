import { lookupTransferMinutes, type PlannerTransferMatrix } from '../transfers/phuket-area-transfer-matrix.v1';
import { checkOutFrom } from '../normalize';
import { PLANNER_TEMPLATE_VERSION } from '../types';
import type { ExperienceCandidate, FixedHotelPickup, PlannerScheduleStop, StayCandidate } from '../types';

const TRANSFER_BUFFER_MINUTES = 15;

export function fixedHotelPickupFits(
  pickup: FixedHotelPickup, stayId: string, checkIn: string, nights: number, day: number,
): boolean {
  if (pickup.hotelPlaceId !== stayId || day < 2 || day > nights) return false;
  const serviceDate = checkOutFrom(checkIn, day - 1);
  return serviceDate >= pickup.serviceFrom && serviceDate < pickup.serviceUntil;
}

export type FilledPhuketPlan = {
  templateVersion: string;
  stay: StayCandidate;
  experiences: ExperienceCandidate[];
  schedule: PlannerScheduleStop[];
};

/**
 * One versioned single-base Phuket itinerary template.
 * Day 1: check-in + light evening stop.
 * Middle days: up to stopsPerDay experiences, then free time at the same place.
 * Final morning: checkout buffer only.
 */
export function fillPhuketSingleBaseTemplate(args: {
  checkIn: string;
  nights: number;
  stay: StayCandidate;
  experiencePicks: ExperienceCandidate[];
  stopsPerDay: number;
  experiencePicksByDay?: ReadonlyMap<number, readonly ExperienceCandidate[]>;
  transferMatrix: PlannerTransferMatrix;
}): FilledPhuketPlan {
  const schedule: PlannerScheduleStop[] = [];
  const usedExperiences: ExperienceCandidate[] = [];
  const regularExperiences = args.experiencePicks.filter((experience) => !experience.fixedHotelPickup);
  const fixedDays = new Map<number, ExperienceCandidate>();
  if (!args.experiencePicksByDay) {
    for (const experience of args.experiencePicks) {
      const pickup = experience.fixedHotelPickup;
      if (!pickup) continue;
      for (let day = 2; day <= args.nights; day++) {
        if (!fixedDays.has(day) && fixedHotelPickupFits(pickup, args.stay.placeId, args.checkIn, args.nights, day)) {
          fixedDays.set(day, experience);
          break;
        }
      }
    }
  }
  let expIdx = 0;

  const checkInTime = args.stay.checkInTime ?? '15:00';
  const checkOutTime = args.stay.checkOutTime ?? '11:00';

  schedule.push({
    dayNumber: 1,
    role: 'accommodation',
    startLocal: checkInTime,
    endLocal: addMinutes(checkInTime, 60),
    placeId: args.stay.placeId,
    accommodationUnitId: args.stay.unitId,
    offerId: args.stay.offerId ?? undefined,
    areaSlug: args.stay.areaSlug ?? undefined,
    durationMinutes: 60,
    label: `Check-in · ${args.stay.placeNameEn}`,
  });

  for (let day = 1; day <= args.nights; day++) {
    const fixed = args.experiencePicksByDay?.get(day)?.find((experience) => experience.fixedHotelPickup)
      ?? fixedDays.get(day);
    const pickup = fixed?.fixedHotelPickup;
    if (fixed && pickup && fixedHotelPickupFits(pickup, args.stay.placeId, args.checkIn, args.nights, day)) {
      const base = { dayNumber: day, placeId: args.stay.placeId, areaSlug: args.stay.areaSlug ?? undefined };
      schedule.push({
        ...base,
        role: 'rest',
        startLocal: addMinutes(pickup.start, -60),
        endLocal: addMinutes(pickup.start, -15),
        durationMinutes: 45,
        label: 'Breakfast / rest window',
      }, {
        ...base,
        role: 'experience',
        startLocal: pickup.start,
        endLocal: pickup.end,
        durationMinutes: minutesBetween(pickup.start, pickup.end),
        experienceId: fixed.experienceId,
        offerId: fixed.offerId,
        label: `${fixed.nameEn} · Hotel pickup`,
      });
      usedExperiences.push(fixed);
      continue;
    }
    const isArrival = day === 1;
    const stopsToday = isArrival ? Math.min(1, args.stopsPerDay) : args.stopsPerDay;
    let cursor = isArrival ? '16:30' : '09:00';
    let lastArea = args.stay.areaSlug;
    let lastPlaceId = args.stay.placeId;

    if (!isArrival) {
      schedule.push({
        dayNumber: day,
        role: 'rest',
        startLocal: '08:00',
        endLocal: '08:45',
        placeId: args.stay.placeId,
        areaSlug: args.stay.areaSlug ?? undefined,
        durationMinutes: 45,
        label: 'Breakfast / rest window',
      });
      cursor = '08:45';
      lastArea = args.stay.areaSlug;
    }

    for (let s = 0; s < stopsToday; s++) {
      const exp = args.experiencePicksByDay
        ? args.experiencePicksByDay.get(day)?.[s]
        : regularExperiences[expIdx++];
      if (!exp || exp.fixedHotelPickup) break;
      const duration = exp.durationMinutes && exp.durationMinutes > 0 ? exp.durationMinutes : 180;
      const transferPad = lastPlaceId === exp.placeId ? 0 : transferPadMinutes(lastArea, exp.areaSlug, args.transferMatrix);
      const start = addMinutes(cursor, transferPad);
      const end = addMinutes(start, duration);
      schedule.push({
        dayNumber: day,
        role: 'experience',
        startLocal: start,
        endLocal: end,
        placeId: exp.placeId,
        experienceId: exp.experienceId,
        offerId: exp.offerId,
        areaSlug: exp.areaSlug ?? undefined,
        durationMinutes: duration,
        label: exp.nameEn,
      });
      usedExperiences.push({ ...exp });
      lastArea = exp.areaSlug;
      lastPlaceId = exp.placeId;
      // Free time stays at this place. A curated cafe is not invented here,
      // and this window is not a charge HELM collects.
      const freeStart = end;
      const freeEnd = addMinutes(freeStart, 60);
      schedule.push({
        dayNumber: day,
        role: 'rest',
        startLocal: freeStart,
        endLocal: freeEnd,
        placeId: exp.placeId,
        areaSlug: exp.areaSlug ?? args.stay.areaSlug ?? undefined,
        durationMinutes: 60,
        label: 'Free time',
      });
      cursor = addMinutes(freeEnd, 30);
    }
  }

  schedule.push({
    dayNumber: args.nights + 1,
    role: 'accommodation',
    startLocal: '08:00',
    endLocal: checkOutTime,
    placeId: args.stay.placeId,
    accommodationUnitId: args.stay.unitId,
    areaSlug: args.stay.areaSlug ?? undefined,
    durationMinutes: minutesBetween('08:00', checkOutTime) || 60,
    label: `Check-out · ${args.stay.placeNameEn}`,
  });

  return {
    templateVersion: PLANNER_TEMPLATE_VERSION,
    stay: args.stay,
    experiences: usedExperiences,
    schedule,
  };
}

function parseHm(hm: string): number {
  const parts = hm.split(':');
  const h = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 0);
  return h * 60 + m;
}

function formatHm(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function addMinutes(hm: string, mins: number): string {
  return formatHm(parseHm(hm) + mins);
}

function minutesBetween(a: string, b: string): number {
  return Math.max(0, parseHm(b) - parseHm(a));
}

function transferPadMinutes(
  fromArea: string | null,
  toArea: string | null,
  matrix: PlannerTransferMatrix,
): number {
  const { minutes } = lookupTransferMinutes(fromArea, toArea, matrix);
  // Missing routes are rejected by the schedule validator.
  return minutes == null ? 0 : minutes + TRANSFER_BUFFER_MINUTES;
}
