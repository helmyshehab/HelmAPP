import type { PlannerDestinationScope } from './types';

/**
 * Primary international arrival airport for a single-city planner scope.
 * When adding a city: extend the return union and map the new scope here
 * (see docs/ops/destination-expansion-playbook.md).
 */
export function destinationAirportForScope(
  scope: PlannerDestinationScope,
): 'HKT' | 'BKK' | 'CNX' {
  if (scope === 'bangkok') return 'BKK';
  if (scope === 'chiang-mai') return 'CNX';
  return 'HKT';
}

/** Domestic move leg when Bangkok precedes Phuket. */
export const THAILAND_COMBO_DOMESTIC_LEG = {
  from: 'BKK' as const,
  to: 'HKT' as const,
};
