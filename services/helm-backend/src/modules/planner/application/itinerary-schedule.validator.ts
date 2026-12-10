import { Injectable } from '@nestjs/common';
import { lookupTransferMinutes, type PlannerTransferMatrix } from '../domain/transfers/phuket-area-transfer-matrix.v1';
import type {
  ExperienceCandidate,
  PlannerDestinationScope,
  PlannerLimitation,
  PlannerScheduleStop,
} from '../domain/types';
import { fixedHotelPickupFits } from '../domain/templates/phuket-single-base.v1';

export type ScheduleValidationInput = {
  checkIn: string;
  checkOut: string;
  nights: number;
  schedule: PlannerScheduleStop[];
  stayAreaSlug: string | null;
  experienceWindows?: Map<string, Array<{ start: string; end: string }>>;
  experiences?: readonly ExperienceCandidate[];
  stayPlaceId?: string;
  /** Minutes reserved between timed stops when a transfer is required. */
  minBufferMinutes?: number;
  /** Destination-keyed matrix override for this validation. */
  transferMatrix?: PlannerTransferMatrix;
};

export type ScheduleValidationResult = {
  ok: boolean;
  limitations: PlannerLimitation[];
};

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Independent schedule validator — reusable by Prompt 6.
 * Uses local dates/times and staff-approved area transfer durations.
 * Missing transfer edges are never treated as zero.
 */
@Injectable()
export class ItineraryScheduleValidator {
  private readonly matricesByScope: Readonly<
    Partial<Record<PlannerDestinationScope, PlannerTransferMatrix>>
  >;

  /**
   * Accepts either a destination-keyed map (`{ phuket, bangkok }`) or a legacy
   * single Phuket-area matrix (test fixtures / older call sites).
   */
  constructor(
    input:
      | PlannerTransferMatrix
      | Readonly<Partial<Record<PlannerDestinationScope, PlannerTransferMatrix>>> = {},
  ) {
    const keys = Object.keys(input);
    const looksLikeScopeMap =
      keys.length > 0 &&
      keys.every((key) => key === 'phuket' || key === 'bangkok' || key === 'chiang-mai');
    this.matricesByScope = looksLikeScopeMap
      ? (input as Partial<Record<PlannerDestinationScope, PlannerTransferMatrix>>)
      : { phuket: input as PlannerTransferMatrix };
  }

  matrixFor(scope: PlannerDestinationScope): PlannerTransferMatrix {
    return this.matricesByScope[scope] ?? {};
  }

  /** Phuket default — prefer {@link matrixFor} when destination is known. */
  get transferMatrix(): PlannerTransferMatrix {
    return this.matrixFor('phuket');
  }

  validate(input: ScheduleValidationInput): ScheduleValidationResult {
    const limitations: PlannerLimitation[] = [];
    const minBuffer = input.minBufferMinutes ?? 15;
    const transferMatrix = input.transferMatrix ?? this.transferMatrix;

    if (input.schedule.length === 0) {
      return {
        ok: false,
        limitations: [{ code: 'empty_schedule', message: 'Schedule has no stops' }],
      };
    }

    if (!input.stayAreaSlug) {
      limitations.push({
        code: 'missing_stay_location',
        message: 'Stay area is unknown; transfer feasibility cannot be evaluated',
        field: 'schedule',
      });
    }

    const byDay = new Map<number, PlannerScheduleStop[]>();
    for (const stop of input.schedule) {
      const list = byDay.get(stop.dayNumber) ?? [];
      list.push(stop);
      byDay.set(stop.dayNumber, list);
    }

    const experienceKeys = new Set<string>();
    for (const experience of input.experiences ?? []) {
      const pickup = experience.fixedHotelPickup;
      if (!pickup) continue;
      const stop = input.schedule.find((item) => item.role === 'experience' &&
        item.experienceId === experience.experienceId && item.offerId === experience.offerId);
      if (!stop || !input.stayPlaceId ||
          !fixedHotelPickupFits(pickup, input.stayPlaceId, input.checkIn, input.nights, stop.dayNumber) ||
          stop.placeId !== input.stayPlaceId || stop.areaSlug !== input.stayAreaSlug ||
          stop.startLocal !== pickup.start || stop.endLocal !== pickup.end ||
          stop.durationMinutes !== parseHm(pickup.end) - parseHm(pickup.start) ||
          input.schedule.some((item) => item !== stop && item.dayNumber === stop.dayNumber && item.role === 'experience')) {
        limitations.push({
          code: 'fixed_hotel_pickup_conflict',
          message: `${experience.nameEn} requires its fixed hotel pickup and return on a free day during the stay`,
          field: 'schedule',
        });
      }
    }
    for (const stop of input.schedule) {
      if (!isValidLocalTime(stop.startLocal) || !isValidLocalTime(stop.endLocal)) {
        limitations.push({
          code: 'invalid_time_format',
          message: `Stop "${stop.label}" has a malformed local time (expected HH:MM)`,
          field: 'schedule',
        });
        continue;
      }

      if (!stop.areaSlug) {
        limitations.push({
          code: 'missing_visit_location',
          message: `Stop "${stop.label}" is missing an area for travel validation`,
          field: 'schedule',
        });
      }

      if (stop.role === 'experience' && !stop.experienceId) {
        limitations.push({ code: 'missing_experience', message: 'Experience stop has no canonical ID', field: 'schedule' });
      }
      if (stop.role === 'experience' && stop.experienceId) {
        if (experienceKeys.has(stop.experienceId)) {
          limitations.push({
            code: 'duplicate_stop',
            message: `Experience ${stop.experienceId} appears more than once`,
            field: 'schedule',
          });
        }
        experienceKeys.add(stop.experienceId);

        {
          const windows = input.experienceWindows?.get(stop.experienceId);
          if (!windows || windows.length === 0) {
            limitations.push({
              code: 'missing_opening_window',
              message: `Stop "${stop.label}" has no applicable published visit window`,
              field: 'schedule',
            });
          } else {
            const fits = windows.some(
              (w) =>
                isValidLocalTime(w.start) &&
                isValidLocalTime(w.end) &&
                parseHm(stop.startLocal) >= parseHm(w.start) &&
                parseHm(stop.endLocal) <= parseHm(w.end),
            );
            if (!fits) {
              limitations.push({
                code: 'outside_opening_window',
                message: `Stop "${stop.label}" is outside published visit windows`,
                field: 'schedule',
              });
            }
          }
        }
      }

      if (!Number.isInteger(stop.dayNumber) || stop.dayNumber < 1 || stop.dayNumber > input.nights + 1) {
        limitations.push({
          code: 'day_boundary',
          message: `Stop day ${stop.dayNumber} is outside the stay window`,
          field: 'schedule',
        });
      }

      if (
        isValidLocalTime(stop.startLocal) &&
        isValidLocalTime(stop.endLocal) &&
        parseHm(stop.endLocal) <= parseHm(stop.startLocal)
      ) {
        limitations.push({
          code: 'invalid_time_window',
          message: `Stop "${stop.label}" ends before it starts`,
          field: 'schedule',
        });
      }
    }

    for (const [day, stops] of byDay) {
      const timed = [...stops]
        .filter((s) => isValidLocalTime(s.startLocal) && isValidLocalTime(s.endLocal))
        .sort((a, b) => parseHm(a.startLocal) - parseHm(b.startLocal));

      for (let i = 0; i < timed.length; i++) {
        const cur = timed[i]!;
        if (i > 0) {
          const prev = timed[i - 1]!;
          if (parseHm(cur.startLocal) < parseHm(prev.endLocal)) {
            limitations.push({
              code: 'overlap',
              message: `Overlapping stops on day ${day}: "${prev.label}" and "${cur.label}"`,
              field: 'schedule',
            });
          }
          // Include rest/meal blocks: travel after breakfast still needs transfer time.
          pushTransferCheck(
            limitations,
            prev,
            cur,
            transferMatrix,
            minBuffer,
          );
        }
      }

      const first = timed[0];
      const last = timed.at(-1);
      if (first && last && input.stayAreaSlug) {
        const atBase = (at: string): PlannerScheduleStop => ({
          dayNumber: day,
          role: 'rest',
          startLocal: at,
          endLocal: at,
          areaSlug: input.stayAreaSlug ?? undefined,
          durationMinutes: 0,
          label: 'Stay base',
        });
        if (first.areaSlug !== input.stayAreaSlug) {
          pushTransferCheck(limitations, atBase('08:00'), first, transferMatrix, minBuffer);
        }
        if (last.areaSlug !== input.stayAreaSlug) {
          pushTransferCheck(limitations, last, atBase('23:59'), transferMatrix, minBuffer);
        }
      }

      const hasMealOrRest = timed.some((s) => s.role === 'meal' || s.role === 'rest');
      const hasExperience = timed.some((s) => s.role === 'experience');
      if (hasExperience && !hasMealOrRest && day <= input.nights) {
        limitations.push({
          code: 'missing_meal_rest_window',
          message: `Day ${day} has experiences without a meal/rest window`,
          field: 'schedule',
        });
      }
    }

    const checkInStop = input.schedule.find(
      (s) => s.dayNumber === 1 && s.role === 'accommodation' && s.label.toLowerCase().includes('check-in'),
    );
    const checkOutStop = input.schedule.find(
      (s) => s.dayNumber === input.nights + 1 && s.role === 'accommodation',
    );
    if (!checkInStop) {
      limitations.push({
        code: 'missing_check_in',
        message: 'Schedule is missing day-1 check-in',
        field: 'schedule',
      });
    }
    if (!checkOutStop) {
      limitations.push({
        code: 'missing_check_out',
        message: 'Schedule is missing checkout on the final morning',
        field: 'schedule',
      });
    }

    return { ok: limitations.length === 0, limitations };
  }
}

function pushTransferCheck(
  limitations: PlannerLimitation[],
  prev: PlannerScheduleStop,
  cur: PlannerScheduleStop,
  matrix: PlannerTransferMatrix,
  minBuffer: number,
): void {
  const fromArea = prev.areaSlug;
  const toArea = cur.areaSlug;
  if (!fromArea || !toArea) {
    limitations.push({
      code: 'missing_visit_location',
      message: `Cannot evaluate transfer between "${prev.label}" and "${cur.label}" without locations`,
      field: 'schedule',
    });
    return;
  }
  if (fromArea === toArea && prev.placeId && prev.placeId === cur.placeId) return;
  if (fromArea === toArea && !prev.placeId && !cur.placeId) return;
  if (!isValidLocalTime(prev.endLocal) || !isValidLocalTime(cur.startLocal)) return;

  const transfer = lookupTransferMinutes(fromArea, toArea, matrix);
  if (transfer.missing || transfer.minutes == null) {
    limitations.push({
      code: 'missing_transfer_duration',
      message: `No staff-approved transfer duration from ${fromArea} to ${toArea}`,
      field: 'schedule',
    });
    return;
  }
  const gap = parseHm(cur.startLocal) - parseHm(prev.endLocal);
  if (gap < transfer.minutes + minBuffer) {
    limitations.push({
      code: 'infeasible_transfer',
      message: `Insufficient transfer/buffer between "${prev.label}" and "${cur.label}" (${gap}m < ${transfer.minutes + minBuffer}m)`,
      field: 'schedule',
    });
  }
}

export function isValidLocalTime(hm: string): boolean {
  return TIME_RE.test(hm);
}

function parseHm(hm: string): number {
  const parts = hm.split(':');
  const h = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 0);
  return h * 60 + m;
}
