import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStaffPublicObservationPreview,
  parseStoredTerms,
  type PublicObservationTerms,
  type PublicRateObservation,
  type StaffPreviewQuery,
} from '../src/modules/pricing/domain/public-rate-observation';

const RMS_SOURCE_URL =
  'https://bookings12.rmscloud.com/Rates/Index/14236/173/?A=2027-03-12&Ad=2&D=2027-03-15';
const RMS_RESOLVED_URL =
  'https://ibe12.rmscloud.com/14236/173?A=03/12/2027&D=03/15/2027&Ad=2&execute=true';
const USV_GENERAL_TERMS_URL = 'https://uluwatusurfvillas.com/terms-and-conditions/';
const OBSERVED_AT = '2026-12-18T11:05:18Z';

const MARCH_QUERY: StaffPreviewQuery = { checkIn: '2027-03-12', checkOut: '2027-03-15', adults: 2, children: 0 };

function usvRmsTerms(): PublicObservationTerms {
  const pending = { status: 'pending' as const, summary: null, sourceUrl: RMS_RESOLVED_URL, ratePlanName: 'Villa Only' };
  return {
    ratePlanCancellation: {
      status: 'confirmed',
      summary: 'If Reservation cancelled less than 30 days prior to arrival payments are non-refundable',
      sourceUrl: RMS_RESOLVED_URL,
      ratePlanName: 'Villa Only',
    },
    propertyGeneralTerms: {
      status: 'conflict',
      summary: 'All payments non-refundable; 50% deposit >1 month ahead, balance auto-charged 30 days prior',
      sourceUrl: USV_GENERAL_TERMS_URL,
      ratePlanName: null,
    },
    depositSchedule: pending,
    balanceTiming: pending,
    amendment: pending,
    noShow: pending,
  };
}

/** RMS shows "Additional rates and fees may apply", so mandatory-fee completeness is unknown. */
function rmsObservation(
  fields: Pick<PublicRateObservation, 'id' | 'unitName' | 'displayedSubtotal' | 'taxAndServiceAmount' | 'displayedTotal'>,
): PublicRateObservation {
  return {
    accommodationUnitId: `unit-${fields.id}`,
    ratePlanName: 'Villa Only',
    observationScope: 'exact_unit_stay',
    checkIn: '2027-03-12',
    checkOut: '2027-03-15',
    adults: 2,
    children: 0,
    observedAt: OBSERVED_AT,
    sourceUrl: RMS_SOURCE_URL,
    resolvedSourceUrl: RMS_RESOLVED_URL,
    currency: 'USD',
    mandatoryFeeCompleteness: 'unknown',
    availabilityShown: 'Only 1 left',
    terms: usvRmsTerms(),
    ...fields,
  };
}

const RMS_OBSERVATIONS: PublicRateObservation[] = [
  rmsObservation({ id: 'usv-meru', unitName: 'Cliff Front 1 - Meru', displayedSubtotal: '2775.00', taxAndServiceAmount: '582.75', displayedTotal: '3357.75' }),
  rmsObservation({ id: 'usv-nila', unitName: 'Ocean View 5 - Nila', displayedSubtotal: '2250.00', taxAndServiceAmount: '472.50', displayedTotal: '2722.50' }),
  rmsObservation({ id: 'usv-manis', unitName: 'Jungle View 27 - Manis', displayedSubtotal: '1875.00', taxAndServiceAmount: '393.75', displayedTotal: '2268.75' }),
];

/** Synthetic record with confirmed fee completeness. Not real evidence. */
function syntheticComplete(overrides: Partial<PublicRateObservation> & Pick<PublicRateObservation, 'id' | 'displayedTotal'>): PublicRateObservation {
  return {
    accommodationUnitId: `unit-${overrides.id}`,
    unitName: `Synthetic ${overrides.id}`,
    ratePlanName: 'Room Only',
    observationScope: 'exact_unit_stay',
    checkIn: '2027-03-12',
    checkOut: '2027-03-15',
    adults: 2,
    children: 0,
    observedAt: OBSERVED_AT,
    sourceUrl: 'https://example.test/synthetic',
    currency: 'USD',
    displayedSubtotal: null,
    taxAndServiceAmount: null,
    mandatoryFeeCompleteness: 'complete',
    availabilityShown: null,
    terms: parseStoredTerms({}, 'Room Only'),
    rateAccess: { access: 'public', statement: 'Synthetic public rate', sourceUrl: 'https://example.test/synthetic' },
    rateRestrictions: {
      status: 'verified',
      statement: 'Synthetic: no restrictions shown',
      sourceUrl: 'https://example.test/synthetic',
      minStayNights: null,
      bookingWindow: null,
      bookingWindowTimezone: null,
      travelWindow: null,
      expiresAt: null,
      bundledServices: [],
      isPackage: false,
    },
    ...overrides,
  };
}

const RMS_EXCLUSIONS = ['mandatory_fees_unknown', 'rate_access_unknown', 'rate_restrictions_unverified'];

test('RMS observations show displayed totals and source but stay out of all-in ranking', () => {
  const preview = buildStaffPublicObservationPreview(MARCH_QUERY, RMS_OBSERVATIONS);

  assert.deepEqual(preview.rankedObservationIds, []);
  assert.equal(preview.cheapestObservationId, null);
  assert.deepEqual(
    preview.items.map((item) => [item.unitName, item.displayedTotal, item.taxAndServiceAmount]),
    [
      ['Cliff Front 1 - Meru', '3357.75', '582.75'],
      ['Ocean View 5 - Nila', '2722.50', '472.50'],
      ['Jungle View 27 - Manis', '2268.75', '393.75'],
    ],
  );
  for (const item of preview.items) {
    assert.equal(item.visibleInStaffPreview, true);
    assert.equal(item.priceKind, 'public_observation');
    assert.equal(item.supplierConfirmed, false);
    assert.equal(item.bookableAvailability, false);
    assert.equal(item.packageTotalEligible, false);
    assert.equal(item.eligibleForAllInRanking, false);
    assert.deepEqual(item.rankingExclusions, RMS_EXCLUSIONS);
    assert.equal(item.sourceUrl, RMS_SOURCE_URL);
    assert.equal(item.resolvedSourceUrl, RMS_RESOLVED_URL);
    assert.equal(item.observedAt, OBSERVED_AT);
    assert.equal(item.availabilityShown, 'Only 1 left');
    assert.equal(item.terms.ratePlanCancellation.status, 'confirmed');
    assert.equal(item.terms.propertyGeneralTerms?.status, 'conflict');
    assert.equal(item.terms.propertyGeneralTerms?.sourceUrl, USV_GENERAL_TERMS_URL);
    for (const key of ['depositSchedule', 'balanceTiming', 'amendment', 'noShow'] as const) {
      assert.equal(item.terms[key].status, 'pending');
    }
  }
});

test('ranking orders synthetic complete-fee records and skips RMS records alongside them', () => {
  const preview = buildStaffPublicObservationPreview(MARCH_QUERY, [
    ...RMS_OBSERVATIONS,
    syntheticComplete({ id: 'complete-high', displayedTotal: '2500.00' }),
    syntheticComplete({ id: 'complete-low', displayedTotal: '1999.99' }),
    syntheticComplete({ id: 'incomplete', displayedTotal: '100.00', mandatoryFeeCompleteness: 'incomplete' }),
  ]);
  assert.deepEqual(preview.rankedObservationIds, ['complete-low', 'complete-high']);
  assert.equal(preview.cheapestObservationId, 'complete-low');
  const incomplete = preview.items.find((item) => item.observationId === 'incomplete')!;
  assert.deepEqual(incomplete.rankingExclusions, ['mandatory_fees_incomplete']);

  const mixed = buildStaffPublicObservationPreview(MARCH_QUERY, [
    syntheticComplete({ id: 'usd', displayedTotal: '2000.00' }),
    syntheticComplete({ id: 'idr', displayedTotal: '30000000', currency: 'IDR' }),
  ]);
  assert.deepEqual(mixed.rankedObservationIds, []);
  assert.deepEqual(mixed.rankingBlockers, ['mixed_currency_ranking']);
});

test('mismatched dates or party, undated prices, monthly medians, property-level, and legacy rows never rank', () => {
  const preview = buildStaffPublicObservationPreview(MARCH_QUERY, [
    syntheticComplete({ id: 'anchor', displayedTotal: '3000.00' }),
    syntheticComplete({ id: 'other-dates', displayedTotal: '1000.00', checkIn: '2027-05-10', checkOut: '2027-05-13' }),
    syntheticComplete({ id: 'other-party', displayedTotal: '1000.00', adults: 4 }),
    syntheticComplete({ id: 'no-party', displayedTotal: '1000.00', adults: null, children: null }),
    syntheticComplete({ id: 'undated', displayedTotal: '900.00', observationScope: 'undated', checkIn: null, checkOut: null }),
    syntheticComplete({ id: 'median', displayedTotal: '1200.00', observationScope: 'monthly_median' }),
    syntheticComplete({ id: 'property', displayedTotal: '1500.00', observationScope: 'property_level', accommodationUnitId: null }),
    syntheticComplete({ id: 'legacy', displayedTotal: '800.00', observationScope: 'legacy' }),
  ]);
  assert.deepEqual(preview.rankedObservationIds, ['anchor']);
  const exclusions = new Map(preview.items.map((item) => [item.observationId, item.rankingExclusions]));
  assert.ok(exclusions.get('other-dates')!.includes('mismatched_dates'));
  assert.ok(exclusions.get('other-party')!.includes('mismatched_party'));
  assert.ok(exclusions.get('no-party')!.includes('mismatched_party'));
  assert.ok(exclusions.get('undated')!.includes('undated_price'));
  assert.ok(exclusions.get('median')!.includes('monthly_median_not_exact_stay'));
  assert.ok(exclusions.get('property')!.includes('property_level_not_exact_unit'));
  assert.ok(exclusions.get('property')!.includes('missing_exact_unit'));
  assert.ok(exclusions.get('legacy')!.includes('legacy_observation_not_stay_evidence'));
  assert.ok(preview.items.every((item) => item.visibleInStaffPreview && !item.supplierConfirmed && !item.packageTotalEligible));
});

test('optional extras and refundable deposits stay visible without changing the displayed total', () => {
  const preview = buildStaffPublicObservationPreview(MARCH_QUERY, [
    syntheticComplete({ id: 'base', displayedTotal: '2400.00' }),
    syntheticComplete({
      id: 'with-extras',
      displayedTotal: '2300.00',
      optionalExtras: [{ label: 'Breakfast', amount: '35.00', currency: 'USD', includedInDisplayedTotal: false }],
      refundableDeposits: [{ label: 'Security deposit', amount: '500.00', currency: 'USD', refundable: true, includedInDisplayedTotal: false }],
    }),
  ]);
  assert.deepEqual(preview.rankedObservationIds, ['with-extras', 'base']);
  const extras = preview.items.find((item) => item.observationId === 'with-extras')!;
  assert.equal(extras.displayedTotal, '2300.00');
  assert.equal(extras.optionalExtras.length, 1);
  assert.equal(extras.refundableDeposits[0]!.refundable, true);
});

test('missing or malformed stored terms are pending, never confirmed', () => {
  for (const raw of [{}, null, { ratePlanCancellation: { status: 'maybe' } }]) {
    const terms = parseStoredTerms(raw, 'Villa Only');
    assert.equal(terms.ratePlanCancellation.status, 'pending');
    assert.equal(terms.depositSchedule.status, 'pending');
    assert.equal(terms.propertyGeneralTerms, null);
  }
});
