/**
 * Rules-first Thailand multi-city recommendation (help-me-choose).
 * Prefer Bangkok then Phuket overnight order until a second combo shape ships.
 */

export type ThailandMultiCityRecommendation = {
  order: ['bangkok', 'phuket'];
  segments: Array<{ destination: 'bangkok' | 'phuket'; nights: number; stayAreaSlug: string }>;
  rationale: string;
  requiresExactDates: true;
};

/** Split nights with Bangkok first; prefer slightly more Bangkok nights on odd totals. */
export function recommendThailandMultiCity(totalNights: number): ThailandMultiCityRecommendation {
  const nights = Number.isFinite(totalNights) ? Math.trunc(totalNights) : 0;
  if (nights < 2) {
    throw new Error('Thailand multi-city recommendation requires at least 2 nights');
  }
  const capped = Math.min(14, Math.max(2, nights));
  const bangkokNights = Math.ceil(capped / 2);
  const phuketNights = capped - bangkokNights;
  return {
    order: ['bangkok', 'phuket'],
    segments: [
      { destination: 'bangkok', nights: bangkokNights, stayAreaSlug: 'sukhumvit' },
      { destination: 'phuket', nights: Math.max(1, phuketNights), stayAreaSlug: 'patong' },
    ],
    rationale:
      'HELM recommends Bangkok then Phuket for first-time Thailand trips: city + culture first, beach recovery second, with domestic BKK→HKT between overnights.',
    requiresExactDates: true,
  };
}
