/** Derive and validate occupancy codes against party composition. */

export function deriveOccupancyCode(adults: number, childCount: number): string {
  if (childCount <= 0) return `${adults}a`;
  return `${adults}a${childCount}c`;
}

/**
 * Accept an explicit occupancy code only when it matches the derived party code.
 * Otherwise return the derived code (caller may surface a limitation).
 */
export function resolveOccupancyCode(
  adults: number,
  childCount: number,
  explicit?: string | null,
): { occupancyCode: string; mismatchedExplicit: boolean } {
  const derived = deriveOccupancyCode(adults, childCount);
  if (!explicit) return { occupancyCode: derived, mismatchedExplicit: false };
  if (explicit === derived) return { occupancyCode: derived, mismatchedExplicit: false };
  return { occupancyCode: derived, mismatchedExplicit: true };
}
