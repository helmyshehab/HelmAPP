import type { StayComparisonOptionRef } from '../../pricing/application/stay-comparison.service';
import type { EstimateParty } from '../../pricing/domain/estimate-types';
import { unitsNeeded } from '../../pricing/domain/stay-comparison';
import { deriveOccupancyCode } from './occupancy';
import type { StayCandidate } from './types';

export type StayComparisonExclusion = {
  unitId: string;
  placeId: string;
  reason: 'no_exact_unit_offer';
};

export type StayComparisonPlan = {
  refs: StayComparisonOptionRef[];
  candidates: Map<string, StayCandidate>;
  excluded: StayComparisonExclusion[];
};

/**
 * Rate code for one priced unit. A whole unit uses the party code. Rooms use the
 * fullest room's share of the party, and every room is priced at that code.
 */
export function comparisonOccupancyCode(candidate: StayCandidate, party: EstimateParty): string {
  if (candidate.unitKind === 'whole_unit') return deriveOccupancyCode(party.adults, party.children);
  const rooms = unitsNeeded(candidate, party).count;
  if (rooms == null) return deriveOccupancyCode(party.adults, party.children);
  return deriveOccupancyCode(Math.ceil(party.adults / rooms), Math.ceil(party.children / rooms));
}

/**
 * One exact-unit offer per unit, preferring a confirmed-available offer. Units that
 * price only through monthly profiles have no unit offer and are left out.
 */
export function planStayComparison(candidates: StayCandidate[], party: EstimateParty): StayComparisonPlan {
  const byUnit = new Map<string, StayCandidate[]>();
  for (const candidate of candidates) {
    const list = byUnit.get(candidate.unitId) ?? [];
    list.push(candidate);
    byUnit.set(candidate.unitId, list);
  }
  const refs: StayComparisonOptionRef[] = [];
  const chosen = new Map<string, StayCandidate>();
  const excluded: StayComparisonExclusion[] = [];
  for (const [unitId, list] of byUnit) {
    const withOffer = list
      .filter((candidate) => candidate.offerId)
      .sort((a, b) => {
        const rank = (c: StayCandidate) => (c.offerAvailability === 'available' ? 0 : 1);
        return rank(a) - rank(b) || a.offerId!.localeCompare(b.offerId!);
      });
    const pick = withOffer[0];
    if (!pick) {
      excluded.push({ unitId, placeId: list[0]!.placeId, reason: 'no_exact_unit_offer' });
      continue;
    }
    chosen.set(unitId, pick);
    refs.push({
      accommodationUnitId: unitId,
      offerId: pick.offerId!,
      occupancyCode: comparisonOccupancyCode(pick, party),
    });
  }
  return { refs, candidates: chosen, excluded };
}
