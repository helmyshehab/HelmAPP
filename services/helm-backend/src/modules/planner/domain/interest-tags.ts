import type { PlannerInterest } from './types';

/**
 * Shared Build ↔ catalog tag mapping for the Phuket pilot.
 * Build interests remain the traveler taxonomy; ranking uses these tag slugs.
 */
export const PLANNER_INTEREST_TAG_MAP: Record<PlannerInterest, readonly string[]> = {
  culture: ['heritage', 'old_town', 'historic'],
  adventure: ['diving', 'islands', 'water_sports'],
  food: ['thai', 'cooking', 'grill', 'cafe', 'coffee'],
  nature: ['beach', 'islands', 'viewpoint', 'spa'],
  nightlife: [
    'nightlife',
    'bar',
    'beach_club',
    'electronic_music',
    'hip_hop',
    'techno',
    'rooftop',
    'sunset',
    'pool_party',
    'romantic',
  ],
} as const;

export function tagsForInterests(interests: readonly PlannerInterest[]): string[] {
  const out = new Set<string>();
  for (const interest of interests) {
    for (const tag of PLANNER_INTEREST_TAG_MAP[interest] ?? []) {
      out.add(tag);
    }
  }
  return [...out].sort();
}

export function stopsForPace(pace: 'relaxed' | 'balanced' | 'packed'): number {
  switch (pace) {
    case 'relaxed':
      return 1;
    case 'balanced':
      return 2;
    case 'packed':
      return 3;
  }
}
