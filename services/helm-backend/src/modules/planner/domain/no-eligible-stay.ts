import type { PlannerDestinationScope } from './types';

/** Traveler-visible no-match when no stay passed hard filters. */
export function noEligibleStayMessage(scope: PlannerDestinationScope): string {
  const label =
    scope === 'bangkok'
      ? 'Bangkok'
      : scope === 'chiang-mai'
        ? 'Chiang Mai'
        : scope === 'phuket'
          ? 'Phuket'
          : scope;
  return `No eligible single-unit ${label} stay matched mandatory constraints`;
}
