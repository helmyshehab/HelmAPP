export const TRAVEL_PARTIES = ['solo', 'couple', 'friends', 'family', 'school_group', 'luxury'] as const;

export type TravelParty = (typeof TRAVEL_PARTIES)[number];

/** Parties we can see from the request. School groups and luxury match only when the traveler asked for them. */
export function deriveTravelParties(adults: number, childCount: number, interestTags: readonly string[]): TravelParty[] {
  const parties: TravelParty[] = [];
  if (adults === 1 && childCount === 0) parties.push('solo');
  else if (adults === 2 && childCount === 0) parties.push('couple');
  else if (adults >= 3 && childCount === 0) parties.push('friends');
  if (childCount > 0) parties.push('family');
  if (interestTags.includes('school_group')) parties.push('school_group');
  if (interestTags.includes('luxury')) parties.push('luxury');
  return parties;
}

/** Unknown suitability fits everyone. A known list must overlap the traveler's parties. */
export function partyFit(suitable: readonly string[] | null | undefined, traveler: readonly string[]): number {
  if (!suitable || suitable.length === 0) return 1;
  return suitable.some((party) => traveler.includes(party)) ? 1 : 0;
}
