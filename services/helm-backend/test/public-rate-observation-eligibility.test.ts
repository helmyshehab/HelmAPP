import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStaffPublicObservationPreview,
  parseStoredBundledServices,
  parseStoredFeeStatements,
  parseStoredTerms,
  type PublicRateObservation,
  type RateRestrictions,
  type StaffPreviewQuery,
} from '../src/modules/pricing/domain/public-rate-observation';

/** Fixtures copied from data/research/canggu-pilot-2027-03; synthetic records are marked as such. */
const AMETIS_URL =
  'https://be.synxis.com/?adult=2&arrive=2027-03-12&chain=10237&child=0&currency=IDR&depart=2027-03-15&hotel=98451&level=hotel&locale=en-US&rooms=1';
const THEANNA_URL = 'https://theannavillaeco.reserve-online.net/?lang=en&checkin=2027-03-12&nights=3&rooms=1&adults=2&children=0';
const BALI_DREAM_URL =
  'https://book-directonline.com/properties/thebalidreamvillaresortcanggu?locale=en&checkInDate=2027-03-12&checkOutDate=2027-03-15&items[0][adults]=2&items[0][children]=0&items[0][infants]=0';
const BALI_DREAM_POLICIES_URL = 'https://book-directonline.com/properties/thebalidreamvillaresortcanggu/policies';
const EASTIN_URL =
  'https://reservations.travelclick.com/103521?HotelId=103521&languageid=1&DateIn=03/12/2027&DateOut=03/15/2027&Adults=2&Children=0&Rooms=1&currency=IDR';
const SYNTHETIC_URL = 'https://example.test/synthetic';

const EVALUATED_AT = '2026-12-18T12:00:00Z';
/** Bali (WITA) is UTC+8 with no daylight saving. */
const BALI_TZ = 'Asia/Makassar';
const MARCH_QUERY: StaffPreviewQuery = { checkIn: '2027-03-12', checkOut: '2027-03-15', adults: 2, children: 0 };

const UNVERIFIED: RateRestrictions = {
  status: 'unverified',
  statement: null,
  sourceUrl: null,
  minStayNights: null,
  bookingWindow: null,
  bookingWindowTimezone: null,
  travelWindow: null,
  expiresAt: null,
  bundledServices: [],
  isPackage: false,
};

const AMETIS_MEMBERS = {
  access: 'members_only' as const,
  statement: 'The indicated rates below only apply to signed in members',
  sourceUrl: AMETIS_URL,
};

const PUBLIC_ENGINE = (sourceUrl: string) => ({
  access: 'public' as const,
  statement: 'Shown on the public direct booking engine without sign-in; no member-only notice',
  sourceUrl,
});

function observation(fields: Partial<PublicRateObservation> & Pick<PublicRateObservation, 'id' | 'displayedTotal'>): PublicRateObservation {
  return {
    accommodationUnitId: `unit-${fields.id}`,
    unitName: fields.id,
    ratePlanName: 'Room Only',
    observationScope: 'exact_unit_stay',
    checkIn: '2027-03-12',
    checkOut: '2027-03-15',
    adults: 2,
    children: 0,
    observedAt: '2026-12-18T11:40:00Z',
    sourceUrl: SYNTHETIC_URL,
    currency: 'IDR',
    displayedSubtotal: null,
    taxAndServiceAmount: null,
    mandatoryFeeCompleteness: 'unknown',
    availabilityShown: null,
    terms: parseStoredTerms({}, fields.ratePlanName ?? 'Room Only'),
    rateRestrictions: UNVERIFIED,
    ...fields,
  };
}

const ametisFlexible = observation({
  id: 'ametis-premiere-flexible',
  unitName: 'Premiere Villa',
  ratePlanName: 'FLEXIBLE',
  sourceUrl: AMETIS_URL,
  displayedSubtotal: '18344211.00',
  taxAndServiceAmount: '4054071.00',
  displayedTotal: '22398282.00',
  rateAccess: AMETIS_MEMBERS,
});

const ametisExtendedStay = observation({
  id: 'ametis-premiere-extended-stay',
  unitName: 'Premiere Villa',
  ratePlanName: 'EXTENDED STAY OFFER - BED & BREAKFAST',
  sourceUrl: AMETIS_URL,
  displayedSubtotal: '15461550.00',
  taxAndServiceAmount: '3417003.00',
  displayedTotal: '18878553.00',
  rateAccess: AMETIS_MEMBERS,
  rateRestrictions: {
    ...UNVERIFIED,
    statement:
      "Min. 3 Nights; Luxury Benefits excluded. No booking window shown; another offer on the page says 'Reserve by 10 December 2026' and was still bookable.",
    sourceUrl: AMETIS_URL,
    minStayNights: 3,
    bundledServices: ['breakfast'],
  },
});

const theannaAine = observation({
  id: 'theanna-aine-room-only',
  unitName: 'Aine - One Bedroom Private Pool Villa',
  observationScope: 'unit_stay_guest_count',
  adults: null,
  children: null,
  displayedGuestCount: 2,
  sourceUrl: THEANNA_URL,
  displayedTotal: '5436936.00',
  rateAccess: PUBLIC_ENGINE(THEANNA_URL),
});

const baliDreamOneBedroom = observation({
  id: 'bali-dream-1br-room-only',
  unitName: '1 Bedroom Private Pool Villa',
  observationScope: 'unit_stay_guest_count',
  adults: null,
  children: null,
  displayedGuestCount: 2,
  sourceUrl: BALI_DREAM_URL,
  displayedTotal: '3996000.00',
  mandatoryFeeCompleteness: 'conflict',
  feeStatements: [
    { statement: "Booking summary: 'Includes taxes + fees'", sourceUrl: BALI_DREAM_URL },
    { statement: "Policies: rates 'subject to an additional 21% service charge and tax'", sourceUrl: BALI_DREAM_POLICIES_URL },
  ],
  rateAccess: PUBLIC_ENGINE(BALI_DREAM_URL),
});

const eastinKickOff = observation({
  id: 'eastin-deluxe-king-kick-off-2027',
  unitName: 'Deluxe King with 24-Hour Stay',
  ratePlanName: 'Kick Off 2027 Room Only',
  sourceUrl: EASTIN_URL,
  displayedSubtotal: '2580000.00',
  taxAndServiceAmount: '541800.00',
  displayedTotal: '3121800.00',
  rateAccess: PUBLIC_ENGINE(EASTIN_URL),
  rateRestrictions: {
    ...UNVERIFIED,
    status: 'conflict',
    statement: "'a minimum of 50% Discount on the rate for a stay in the current month', offered for a 12-15 March 2027 stay",
    sourceUrl: EASTIN_URL,
  },
});

const CANGGU = [ametisFlexible, ametisExtendedStay, theannaAine, baliDreamOneBedroom, eastinKickOff];

/** Synthetic public room-only stay with every eligibility fact verified. Not real evidence. */
function eligible(id: string, overrides: Partial<PublicRateObservation> = {}): PublicRateObservation {
  return observation({
    id,
    displayedTotal: '4000000.00',
    mandatoryFeeCompleteness: 'complete',
    rateAccess: { access: 'public', statement: 'Synthetic public rate', sourceUrl: SYNTHETIC_URL },
    rateRestrictions: { ...UNVERIFIED, status: 'verified', statement: 'Synthetic: no restrictions shown', sourceUrl: SYNTHETIC_URL },
    ...overrides,
  });
}

const sorted = (values: string[]) => [...values].sort();

test('Canggu fixtures keep displayed amounts and sources visible, each with its own exclusions', () => {
  const preview = buildStaffPublicObservationPreview(MARCH_QUERY, CANGGU, EVALUATED_AT);
  assert.deepEqual(preview.rankedObservationIds, []);
  assert.equal(preview.cheapestObservationId, null);
  assert.equal(preview.evaluatedAt, EVALUATED_AT);

  const byId = new Map(preview.items.map((item) => [item.observationId, item]));
  const expected: Record<string, string[]> = {
    'ametis-premiere-flexible': ['rate_access_members_only', 'mandatory_fees_unknown', 'rate_restrictions_unverified'],
    'ametis-premiere-extended-stay': ['rate_access_members_only', 'mandatory_fees_unknown', 'rate_restrictions_unverified'],
    'theanna-aine-room-only': ['party_breakdown_unknown', 'mandatory_fees_unknown', 'rate_restrictions_unverified'],
    'bali-dream-1br-room-only': ['party_breakdown_unknown', 'mandatory_fees_conflict', 'rate_restrictions_unverified'],
    'eastin-deluxe-king-kick-off-2027': ['mandatory_fees_unknown', 'rate_restrictions_conflict'],
  };
  for (const obs of CANGGU) {
    const item = byId.get(obs.id)!;
    assert.deepEqual(sorted(item.rankingExclusions), sorted(expected[obs.id]!), obs.id);
    assert.equal(item.displayedTotal, obs.displayedTotal);
    assert.equal(item.sourceUrl, obs.sourceUrl);
    assert.equal(item.visibleInStaffPreview, true);
    assert.equal(item.eligibleForAllInRanking, false);
    assert.equal(item.priceKind, 'public_observation');
    assert.equal(item.supplierConfirmed, false);
    assert.equal(item.bookableAvailability, false);
    assert.equal(item.packageTotalEligible, false);
  }

  const ametis = byId.get('ametis-premiere-flexible')!;
  assert.deepEqual(ametis.rateAccess, AMETIS_MEMBERS);
  assert.equal(ametis.displayedSubtotal, '18344211.00');
  assert.equal(ametis.taxAndServiceAmount, '4054071.00');

  for (const id of ['theanna-aine-room-only', 'bali-dream-1br-room-only']) {
    const item = byId.get(id)!;
    assert.equal(item.observationScope, 'unit_stay_guest_count');
    assert.equal(item.displayedGuestCount, 2);
    assert.equal(item.adults, null, 'Guests 2 is not stored as two adults');
    assert.equal(item.children, null, 'Guests 2 is not stored as zero children');
  }

  const baliDream = byId.get('bali-dream-1br-room-only')!;
  assert.equal(baliDream.mandatoryFeeCompleteness, 'conflict');
  assert.deepEqual(baliDream.feeStatements.map((s) => s.sourceUrl), [BALI_DREAM_URL, BALI_DREAM_POLICIES_URL]);
  assert.match(baliDream.feeStatements[0]!.statement, /Includes taxes \+ fees/);
  assert.match(baliDream.feeStatements[1]!.statement, /additional 21%/);

  const eastin = byId.get('eastin-deluxe-king-kick-off-2027')!;
  assert.equal(eastin.rateRestrictions.status, 'conflict');
  assert.match(eastin.rateRestrictions.statement!, /current month/);

  const extended = byId.get('ametis-premiere-extended-stay')!;
  assert.equal(extended.rateRestrictions.minStayNights, 3);
  assert.deepEqual(extended.rateRestrictions.bundledServices, ['breakfast']);
  assert.equal(extended.rateRestrictions.isPackage, false);
});

test('Ametis Extended Stay minimum stay is checked against the requested stay', () => {
  const twoNights = buildStaffPublicObservationPreview(
    { ...MARCH_QUERY, checkOut: '2027-03-14' },
    [ametisExtendedStay],
    EVALUATED_AT,
  );
  assert.ok(twoNights.items[0]!.rankingExclusions.includes('minimum_stay_not_met'));
  const threeNights = buildStaffPublicObservationPreview(MARCH_QUERY, [ametisExtendedStay], EVALUATED_AT);
  assert.ok(!threeNights.items[0]!.rankingExclusions.includes('minimum_stay_not_met'));
});

test('each blocker excludes an otherwise eligible public room-only stay on its own', () => {
  const verified = (r: Partial<RateRestrictions>): RateRestrictions => ({
    ...UNVERIFIED,
    status: 'verified',
    statement: 'Synthetic restriction text',
    sourceUrl: SYNTHETIC_URL,
    ...r,
  });
  const cases: Array<[PublicRateObservation, string[]]> = [
    [eligible('members-only', { rateAccess: AMETIS_MEMBERS }), ['rate_access_members_only']],
    [eligible('access-unknown', { rateAccess: { access: 'unknown', statement: null, sourceUrl: null } }), ['rate_access_unknown']],
    [eligible('access-missing', { rateAccess: undefined }), ['rate_access_unknown']],
    [eligible('public-without-evidence', { rateAccess: { access: 'public', statement: null, sourceUrl: SYNTHETIC_URL } }), ['rate_access_unknown']],
    [
      eligible('guest-count-only', { observationScope: 'unit_stay_guest_count', adults: null, children: null, displayedGuestCount: 2 }),
      ['party_breakdown_unknown'],
    ],
    [
      eligible('guest-count-mismatch', { observationScope: 'unit_stay_guest_count', adults: null, children: null, displayedGuestCount: 3 }),
      ['party_breakdown_unknown', 'mismatched_party'],
    ],
    [
      eligible('fee-conflict', {
        mandatoryFeeCompleteness: 'conflict',
        feeStatements: [
          { statement: 'Includes taxes', sourceUrl: SYNTHETIC_URL },
          { statement: 'Taxes extra', sourceUrl: `${SYNTHETIC_URL}/policies` },
        ],
      }),
      ['mandatory_fees_conflict'],
    ],
    [eligible('restrictions-unverified', { rateRestrictions: UNVERIFIED }), ['rate_restrictions_unverified']],
    [eligible('restrictions-missing', { rateRestrictions: undefined }), ['rate_restrictions_unverified']],
    [eligible('restrictions-conflict', { rateRestrictions: verified({ status: 'conflict' }) }), ['rate_restrictions_conflict']],
    [eligible('verified-without-source', { rateRestrictions: verified({ sourceUrl: null }) }), ['rate_restrictions_unverified']],
    [eligible('package', { rateRestrictions: verified({ isPackage: true, bundledServices: ['spa', 'dinner'] }) }), ['package_not_room_only']],
    [eligible('min-stay-4', { rateRestrictions: verified({ minStayNights: 4 }) }), ['minimum_stay_not_met']],
    [
      eligible('travel-window-short', { rateRestrictions: verified({ travelWindow: { start: '2027-03-01', end: '2027-03-14' } }) }),
      ['travel_window_not_met'],
    ],
    [
      eligible('travel-window-late', { rateRestrictions: verified({ travelWindow: { start: '2027-03-13', end: null } }) }),
      ['travel_window_not_met'],
    ],
    [
      eligible('booking-window-closed', {
        rateRestrictions: verified({ bookingWindow: { start: null, end: '2026-12-11' }, bookingWindowTimezone: BALI_TZ }),
      }),
      ['booking_window_not_met'],
    ],
    [
      eligible('booking-window-not-open', {
        rateRestrictions: verified({ bookingWindow: { start: '2027-01-01', end: null }, bookingWindowTimezone: BALI_TZ }),
      }),
      ['booking_window_not_met'],
    ],
    [
      eligible('booking-window-no-timezone', { rateRestrictions: verified({ bookingWindow: { start: '2026-12-01', end: '2027-01-01' } }) }),
      ['booking_window_timezone_unverified'],
    ],
    [
      eligible('booking-window-blank-timezone', {
        rateRestrictions: verified({ bookingWindow: { start: '2026-12-01', end: '2027-01-01' }, bookingWindowTimezone: '  ' }),
      }),
      ['booking_window_timezone_unverified'],
    ],
    [
      eligible('booking-window-unknown-timezone', {
        rateRestrictions: verified({ bookingWindow: { start: '2026-12-01', end: '2027-01-01' }, bookingWindowTimezone: 'Bali/Canggu' }),
      }),
      ['booking_window_timezone_unverified'],
    ],
    [
      eligible('public-blank-statement', { rateAccess: { access: 'public', statement: '   ', sourceUrl: SYNTHETIC_URL } }),
      ['rate_access_unknown'],
    ],
    [
      eligible('public-blank-source', { rateAccess: { access: 'public', statement: 'Public rate', sourceUrl: '\t\n' } }),
      ['rate_access_unknown'],
    ],
    [eligible('verified-blank-statement', { rateRestrictions: verified({ statement: ' ' }) }), ['rate_restrictions_unverified']],
    [eligible('verified-blank-source', { rateRestrictions: verified({ sourceUrl: '' }) }), ['rate_restrictions_unverified']],
    [eligible('expired', { rateRestrictions: verified({ expiresAt: '2026-12-11T00:00:00Z' }) }), ['offer_expired']],
  ];

  const satisfied = [
    eligible('base', { displayedTotal: '4000000.00' }),
    eligible('restrictions-satisfied', {
      displayedTotal: '3500000.00',
      rateRestrictions: verified({
        minStayNights: 3,
        travelWindow: { start: '2027-03-01', end: '2027-03-15' },
        bookingWindow: { start: '2026-12-01', end: '2027-01-01' },
        bookingWindowTimezone: BALI_TZ,
        expiresAt: '2027-01-01T00:00:00Z',
      }),
    }),
    eligible('breakfast-included', {
      displayedTotal: '3800000.00',
      rateRestrictions: verified({ bundledServices: ['breakfast'] }),
    }),
  ];

  const preview = buildStaffPublicObservationPreview(MARCH_QUERY, [...cases.map(([obs]) => obs), ...satisfied], EVALUATED_AT);
  const byId = new Map(preview.items.map((item) => [item.observationId, item]));
  for (const [obs, exclusions] of cases) {
    const item = byId.get(obs.id)!;
    assert.deepEqual(item.rankingExclusions, exclusions, obs.id);
    assert.equal(item.visibleInStaffPreview, true, obs.id);
    assert.equal(item.displayedTotal, obs.displayedTotal, obs.id);
  }
  assert.deepEqual(preview.rankedObservationIds, ['restrictions-satisfied', 'breakfast-included', 'base']);
  assert.equal(preview.cheapestObservationId, 'restrictions-satisfied');
  assert.ok(preview.items.every((item) => !item.supplierConfirmed && !item.packageTotalEligible && !item.bookableAvailability));
});

test('an eligible synthetic stay ranks alongside the Canggu fixtures without promoting them', () => {
  const preview = buildStaffPublicObservationPreview(MARCH_QUERY, [...CANGGU, eligible('synthetic-public-room-only')], EVALUATED_AT);
  assert.deepEqual(preview.rankedObservationIds, ['synthetic-public-room-only']);
  assert.equal(preview.items.length, CANGGU.length + 1);
});

test('a date-only booking window closes at local midnight in Bali, not at UTC midnight', () => {
  // Window [.., 2026-12-11) in Asia/Makassar closes at 2026-12-11T00:00+08:00 = 2026-12-10T16:00:00Z.
  const closesAtBaliMidnight = eligible('bali-booking-window', {
    rateRestrictions: {
      ...UNVERIFIED,
      status: 'verified',
      statement: "Book by 10 December 2026",
      sourceUrl: SYNTHETIC_URL,
      bookingWindow: { start: null, end: '2026-12-11' },
      bookingWindowTimezone: BALI_TZ,
    },
  });
  const at = (instant: string) => buildStaffPublicObservationPreview(MARCH_QUERY, [closesAtBaliMidnight], instant).items[0]!;

  const beforeMidnight = at('2026-12-10T15:59:59Z'); // 23:59:59 on 10 Dec in Bali
  assert.deepEqual(beforeMidnight.rankingExclusions, []);
  assert.equal(beforeMidnight.eligibleForAllInRanking, true);

  const atMidnight = at('2026-12-10T16:00:00Z'); // 00:00 on 11 Dec in Bali; still 10 Dec in UTC
  assert.deepEqual(atMidnight.rankingExclusions, ['booking_window_not_met']);

  const afterMidnight = at('2026-12-10T16:30:00Z');
  assert.deepEqual(afterMidnight.rankingExclusions, ['booking_window_not_met']);
  assert.equal(afterMidnight.visibleInStaffPreview, true);

  // A window that opens on 11 Dec Bali time is open after Bali midnight even though UTC is still 10 Dec.
  const opensAtBaliMidnight = eligible('bali-opens', {
    rateRestrictions: { ...closesAtBaliMidnight.rateRestrictions!, bookingWindow: { start: '2026-12-11', end: null } },
  });
  assert.deepEqual(
    buildStaffPublicObservationPreview(MARCH_QUERY, [opensAtBaliMidnight], '2026-12-10T16:00:00Z').items[0]!.rankingExclusions,
    [],
  );
  assert.deepEqual(
    buildStaffPublicObservationPreview(MARCH_QUERY, [opensAtBaliMidnight], '2026-12-10T15:59:59Z').items[0]!.rankingExclusions,
    ['booking_window_not_met'],
  );
});

test('offer expiry compares instants regardless of the booking-window timezone', () => {
  const expiring = eligible('expiring', {
    rateRestrictions: {
      ...UNVERIFIED,
      status: 'verified',
      statement: 'Offer ends 2026-12-10T16:00:00Z',
      sourceUrl: SYNTHETIC_URL,
      expiresAt: '2026-12-10T16:00:00Z',
      bookingWindowTimezone: BALI_TZ,
    },
  });
  const at = (instant: string) => buildStaffPublicObservationPreview(MARCH_QUERY, [expiring], instant).items[0]!.rankingExclusions;
  assert.deepEqual(at('2026-12-10T15:59:59Z'), []);
  assert.deepEqual(at('2026-12-10T16:00:00Z'), ['offer_expired']);
  assert.deepEqual(at('2026-12-11T00:00:00+08:00'), ['offer_expired']);
});

test('stored fee statements and bundled services that are malformed are dropped, not trusted', () => {
  assert.deepEqual(parseStoredFeeStatements([{ statement: '  ', sourceUrl: 'https://a.test' }]), []);
  assert.deepEqual(parseStoredFeeStatements([{ statement: 'Includes taxes', sourceUrl: '\t' }]), []);
  assert.deepEqual(parseStoredFeeStatements([{ statement: 'Includes taxes' }]), []);
  assert.deepEqual(parseStoredFeeStatements(null), []);
  assert.deepEqual(parseStoredFeeStatements([{ statement: 'A', sourceUrl: 'https://a.test' }]), [{ statement: 'A', sourceUrl: 'https://a.test' }]);
  assert.deepEqual(parseStoredBundledServices(['breakfast', 3]), []);
  assert.deepEqual(parseStoredBundledServices(['breakfast']), ['breakfast']);
});
