import { windowsForTripDay } from '../planner/domain/opening-hours';

type Point = { latitude: number; longitude: number };
export type NightVenue = Point & {
  id: string; name: string; address: string; kind: 'dinner' | 'nightlife';
  openingHours: unknown; lowMinor: number; highMinor: number; dressCode?: string | null;
};
const minute = 60_000;
const thaiTime = (at: number) => new Date(at + 7 * 60 * minute).toISOString().slice(11, 16);

export function chooseNightEdit(input: {
  date: string; now: number; hotel: Point; adults: number;
  venues: NightVenue[]; blocked: Array<{ start: number; end: number }>;
}) {
  const at = (hm: string) => Date.parse(input.date + 'T' + hm + ':00+07:00');
  const available = input.venues.flatMap((venue) => {
    if (venue.lowMinor <= 0 || venue.highMinor < venue.lowMinor || !venue.address.trim()) return [];
    const distanceKm = Math.hypot(111 * (venue.latitude - input.hotel.latitude),
      110 * (venue.longitude - input.hotel.longitude));
    if (distanceKm > 1) return [];
    const walkMinutes = Math.max(5, Math.ceil(distanceKm * 1.8 / 3 * 60) + 3);
    const duration = (venue.kind === 'dinner' ? 60 : 45) * minute;
    const depart = Math.max(at(venue.kind === 'dinner' ? '18:30' : '19:45'),
      Math.ceil((input.now + 5 * minute) / (5 * minute)) * (5 * minute));
    for (const window of windowsForTripDay(venue.openingHours, input.date, 1)) {
      const start = Math.max(depart + walkMinutes * minute, at(window.start));
      const end = start + duration;
      const back = end + walkMinutes * minute;
      if (back > at('22:00') || end > at(window.end) ||
          input.blocked.some((block) => start - (walkMinutes + 15) * minute < block.end &&
            back + 15 * minute > block.start)) continue;
      return [{
        id: venue.id, name: venue.name, kind: venue.kind, address: venue.address, walkMinutes,
        startLocal: thaiTime(start), returnLocal: thaiTime(back), dressCode: venue.dressCode,
        lowMinor: venue.lowMinor * input.adults, highMinor: venue.highMinor * input.adults,
      }];
    }
    return [];
  }).sort((a, b) => a.walkMinutes - b.walkMinutes || a.highMinor - b.highMinor || a.name.localeCompare(b.name));
  const dinner = available.find((venue) => venue.kind === 'dinner');
  const nightlife = available.find((venue) => venue.kind === 'nightlife' && venue.id !== dinner?.id);
  return [...(dinner ? [dinner] : []), ...(nightlife ? [nightlife] : [])];
}
