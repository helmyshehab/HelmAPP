import type { PlannerScheduleStop } from '../types';
import { lookupTransferMinutes, type PlannerTransferMatrix } from '../transfers/phuket-area-transfer-matrix.v1';
import type { PlacePoint } from './place-nearest-cafe';

const TRANSFER_BUFFER_MINUTES = 15;
/** Last free stop of a day must finish early enough to return to the stay. */
const DAY_RETURN_BY_HM = '22:00';

export type FreeAttraction = {
  experienceId: string;
  placeId: string;
  nameEn: string;
  areaSlug: string;
  latitude: number;
  longitude: number;
  opens: string;
  closes: string;
  durationMinutes: number;
  openingHoursRaw?: unknown;
};

/**
 * One free published attraction in an open gap.
 * It is not an offer and is not a HELM charge.
 */
export function applyFreeAttractionVisit(args: {
  schedule: PlannerScheduleStop[];
  nights: number;
  stay: PlacePoint;
  experiences: readonly { experienceId: string; fixedHotelPickup?: unknown }[];
  attractions: readonly FreeAttraction[];
  places: readonly PlacePoint[];
  matrix: PlannerTransferMatrix;
}): PlannerScheduleStop[] {
  if (args.attractions.length === 0) return args.schedule;
  const places = new Map(args.places.map((place) => [place.placeId, place]));
  places.set(args.stay.placeId, args.stay);
  const away = new Set(
    args.experiences.filter((experience) => experience.fixedHotelPickup).map((experience) => experience.experienceId),
  );
  void away;
  const ids = new Set(args.attractions.map((attraction) => attraction.placeId));
  const base = args.schedule.filter(
    (stop) => !(stop.placeId && ids.has(stop.placeId) && stop.role === 'rest' && !stop.experienceId),
  );

  let best: { attraction: FreeAttraction; day: number; start: string; distanceKm: number } | null =
    null;
  for (const attraction of args.attractions) {
    for (let day = 1; day <= args.nights; day++) {
      const stops = base
        .filter((stop) => stop.dayNumber === day && isHm(stop.startLocal) && isHm(stop.endLocal))
        .sort((a, b) => parseHm(a.startLocal) - parseHm(b.startLocal));
      for (let i = 0; i < stops.length; i++) {
        const prev = stops[i]!;
        const nextStop = stops[i + 1];
        const origin = pointFor(prev, places, args.stay);
        const toSite = lookupTransferMinutes(
          origin.areaSlug ?? prev.areaSlug ?? null,
          attraction.areaSlug,
          args.matrix,
        );
        if (toSite.minutes == null) continue;
        let earliest = parseHm(prev.endLocal) + toSite.minutes + TRANSFER_BUFFER_MINUTES;
        earliest = Math.max(earliest, parseHm(attraction.opens));
        let latestFinish = parseHm(attraction.closes);
        if (nextStop) {
          const back = lookupTransferMinutes(
            attraction.areaSlug,
            nextStop.areaSlug ?? null,
            args.matrix,
          );
          if (back.minutes == null) continue;
          latestFinish = Math.min(
            latestFinish,
            parseHm(nextStop.startLocal) - back.minutes - TRANSFER_BUFFER_MINUTES,
          );
        } else {
          const home = lookupTransferMinutes(
            attraction.areaSlug,
            args.stay.areaSlug ?? null,
            args.matrix,
          );
          if (home.minutes == null) continue;
          latestFinish = Math.min(
            latestFinish,
            parseHm(DAY_RETURN_BY_HM) - home.minutes - TRANSFER_BUFFER_MINUTES,
          );
        }
        if (earliest + attraction.durationMinutes > latestFinish) continue;
        const start = Math.max(earliest, latestFinish - attraction.durationMinutes);
        if (start + attraction.durationMinutes > latestFinish) continue;
        const distanceKm = distance(origin, attraction);
        if (
          !best ||
          distanceKm < best.distanceKm ||
          (distanceKm === best.distanceKm &&
            (day < best.day || (day === best.day && formatHm(start) < best.start)))
        ) {
          best = { attraction, day, start: formatHm(start), distanceKm };
        }
      }
    }
  }
  if (!best) return args.schedule;
  const stop: PlannerScheduleStop = {
    dayNumber: best.day,
    role: 'rest',
    startLocal: best.start,
    endLocal: addMinutes(best.start, best.attraction.durationMinutes),
    placeId: best.attraction.placeId,
    areaSlug: best.attraction.areaSlug,
    durationMinutes: best.attraction.durationMinutes,
    label: `${best.attraction.nameEn} · Free`,
  };
  const next = [...base];
  let index = next.length;
  for (let i = 0; i < next.length; i++) {
    const current = next[i]!;
    if (
      current.dayNumber > stop.dayNumber ||
      (current.dayNumber === stop.dayNumber && current.startLocal > stop.startLocal)
    ) {
      index = i;
      break;
    }
  }
  next.splice(index, 0, stop);
  return next;
}

function pointFor(
  stop: PlannerScheduleStop,
  places: ReadonlyMap<string, PlacePoint>,
  stay: PlacePoint,
): PlacePoint {
  if (stop.placeId && places.has(stop.placeId)) return places.get(stop.placeId)!;
  return {
    placeId: stop.placeId ?? stay.placeId,
    areaSlug: stop.areaSlug ?? stay.areaSlug,
    latitude: null,
    longitude: null,
  };
}

function distance(origin: PlacePoint, attraction: FreeAttraction): number {
  if (origin.latitude == null || origin.longitude == null) {
    return origin.areaSlug === attraction.areaSlug ? 0 : Number.POSITIVE_INFINITY;
  }
  const earth = 6371;
  const lat1 = (origin.latitude * Math.PI) / 180;
  const lat2 = (attraction.latitude * Math.PI) / 180;
  const dLat = ((attraction.latitude - origin.latitude) * Math.PI) / 180;
  const dLon = ((attraction.longitude - origin.longitude) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(h)));
}

function isHm(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function parseHm(value: string): number {
  const [h, m] = value.split(':');
  return Number(h) * 60 + Number(m);
}

function formatHm(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function addMinutes(value: string, minutes: number): string {
  return formatHm(parseHm(value) + minutes);
}
