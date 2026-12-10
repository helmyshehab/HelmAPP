const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export type TimeWindow = { start: string; end: string };

export type WeekdayKey = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

const WEEKDAY_KEYS: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export type DaySchedule =
  | { closed: true }
  | { windows: TimeWindow[] };

export type OpeningHoursPayload = {
  daily?: TimeWindow;
  weekly?: Partial<Record<WeekdayKey, DaySchedule>>;
};

function normalizeHm(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const hm = value.slice(0, 5);
  return HM.test(hm) ? hm : null;
}

export function weekdayKeyForTripDay(checkInIso: string, dayNumber: number): WeekdayKey {
  const base = new Date(`${checkInIso}T12:00:00`);
  base.setDate(base.getDate() + Math.max(0, dayNumber - 1));
  return WEEKDAY_KEYS[base.getDay()]!;
}

/** Backward-compatible daily span when weekly is absent. */
export function legacyDailyWindow(raw: unknown): TimeWindow | null {
  if (!raw || typeof raw !== 'object') return null;
  const daily = (raw as OpeningHoursPayload).daily;
  if (!daily) return null;
  const start = normalizeHm(daily.start);
  const end = normalizeHm(daily.end);
  if (!start || !end) return null;
  return { start, end };
}

export function windowsForTripDay(
  raw: unknown,
  checkInIso: string,
  dayNumber: number,
): TimeWindow[] {
  if (!raw || typeof raw !== 'object') return [];
  const payload = raw as OpeningHoursPayload;
  const key = weekdayKeyForTripDay(checkInIso, dayNumber);
  const weekly = payload.weekly?.[key];
  if (weekly) {
    if ('closed' in weekly && weekly.closed) return [];
    const windows = 'windows' in weekly ? weekly.windows : [];
    return windows
      .map((window) => {
        const start = normalizeHm(window.start);
        const end = normalizeHm(window.end);
        return start && end ? { start, end } : null;
      })
      .filter((window): window is TimeWindow => window != null);
  }
  const daily = legacyDailyWindow(raw);
  return daily ? [daily] : [];
}

/** Merged open span for a day (earliest open, latest close). Same-day only; does not cross midnight. */
export function planningSpanForTripDay(
  raw: unknown,
  checkInIso: string,
  dayNumber: number,
): TimeWindow | null {
  const windows = windowsForTripDay(raw, checkInIso, dayNumber);
  if (windows.length === 0) return null;
  let opens = windows[0]!.start;
  let closes = windows[0]!.end;
  for (const window of windows.slice(1)) {
    if (parseHm(window.start) < parseHm(opens)) opens = window.start;
    if (parseHm(window.end) > parseHm(closes)) closes = window.end;
  }
  if (parseHm(opens) >= parseHm(closes)) return null;
  return { start: opens, end: closes };
}

export function isOpenAtHm(
  raw: unknown,
  checkInIso: string,
  dayNumber: number,
  hm: string,
): boolean {
  const at = parseHm(hm);
  return windowsForTripDay(raw, checkInIso, dayNumber).some((window) => {
    return at >= parseHm(window.start) && at + 60 <= parseHm(window.end);
  });
}

export function parseHm(hm: string): number {
  const parts = hm.split(':');
  return Number(parts[0] ?? 0) * 60 + Number(parts[1] ?? 0);
}

/** Broad span for catalog listing when only weekly hours exist. */
export function listingHoursSpan(raw: unknown): TimeWindow | null {
  const daily = legacyDailyWindow(raw);
  if (daily) return daily;
  if (!raw || typeof raw !== 'object') return null;
  const weekly = (raw as OpeningHoursPayload).weekly;
  if (!weekly) return null;
  let open: string | null = null;
  let close: string | null = null;
  for (const key of WEEKDAY_KEYS) {
    const day = weekly[key];
    if (!day || ('closed' in day && day.closed)) continue;
    const windows = 'windows' in day ? day.windows : [];
    for (const window of windows) {
      const start = normalizeHm(window.start);
      const end = normalizeHm(window.end);
      if (!start || !end) continue;
      if (!open || parseHm(start) < parseHm(open)) open = start;
      if (!close || parseHm(end) > parseHm(close)) close = end;
    }
  }
  if (!open || !close || parseHm(open) >= parseHm(close)) return null;
  return { start: open, end: close };
}