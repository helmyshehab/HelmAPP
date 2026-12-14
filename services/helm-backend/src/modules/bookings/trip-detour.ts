import { windowsForTripDay } from '../planner/domain/opening-hours';

type Point = { latitude: number; longitude: number };
export type DetourVenue = Point & {
  id: string; name: string; openingHours: unknown; lowMinor: number; highMinor: number;
};
export type FixedStop = { id: string; label: string; at: number; pointName: string };
export type DetourBlock = { label: string; starts: number; ends: number; flexible: boolean };

const minute = 60_000;
const visit = 25 * minute;
const pickupBuffer = 15;
const localHm = (at: number) => new Date(at + 7 * 60 * minute).toISOString().slice(11, 16);

export function findTripDetour(input: {
  date: string; now: number; fixed: FixedStop; anchor: Point; adults: number;
  venues: DetourVenue[]; blocks: DetourBlock[]; mode: 'rescue' | 'detour';
}) {
  const { date, now, fixed, anchor, adults, venues, blocks, mode } = input;
  const earliest = Math.ceil((now + 5 * minute) / (5 * minute)) * (5 * minute);
  const candidates = venues.flatMap((venue) => {
    const distanceKm = Math.hypot(111 * (venue.latitude - anchor.latitude),
      110 * (venue.longitude - anchor.longitude));
    if (distanceKm > 0.7 || venue.lowMinor <= 0 || venue.highMinor < venue.lowMinor) return [];
    // Allow for indirect streets and slower walking in rain. This is a planning estimate.
    const walkMinutes = Math.max(5, Math.ceil(distanceKm * 1.8 / 3 * 60) + 3);
    const leaveBy = fixed.at - (walkMinutes + pickupBuffer) * minute;
    for (const window of windowsForTripDay(venue.openingHours, date, 1)) {
      const opens = Date.parse(date + 'T' + window.start + ':00+07:00');
      const closes = Date.parse(date + 'T' + window.end + ':00+07:00');
      const start = Math.max(earliest + walkMinutes * minute, opens);
      const end = start + visit;
      if (start - now > 30 * minute || end > leaveBy || end > closes) continue;
      const collisions = blocks.filter((block) => block.starts < end + walkMinutes * minute &&
        block.ends > start - walkMinutes * minute);
      if (collisions.some((block) => !block.flexible || mode === 'detour' || block.starts < now)) continue;
      return [{
        venueId: venue.id, name: venue.name, fixedId: fixed.id, fixedLabel: fixed.label,
        fixedAt: new Date(fixed.at).toISOString(), anchorName: fixed.pointName, walkMinutes,
        bufferMinutes: pickupBuffer, startLocal: localHm(start), endLocal: localHm(end), leaveBy: localHm(leaveBy),
        removed: collisions.map(({ label }) => label), lowMinor: venue.lowMinor * adults, highMinor: venue.highMinor * adults,
      }];
    }
    return [];
  });
  return candidates.sort((a, b) => a.walkMinutes - b.walkMinutes || a.highMinor - b.highMinor ||
    a.name.localeCompare(b.name))[0] ?? null;
}
