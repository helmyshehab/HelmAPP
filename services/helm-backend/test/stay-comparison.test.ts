import assert from 'node:assert/strict';
import test from 'node:test';
import type { AccommodationUnitView, OfferRateView, RateOrigin } from '../src/modules/pricing/domain/estimate-types.ts';
import {
  chooseWholeUnitNightRate,
  compareStayOptions,
  priceStayOption,
  type StayOptionInput,
} from '../src/modules/pricing/domain/stay-comparison.ts';

const stay = { checkIn: '2027-07-10', checkOut: '2027-07-13' };
const nights = ['2027-07-10', '2027-07-11', '2027-07-12'];

function rate(id: string, overrides: Partial<OfferRateView> = {}): OfferRateView {
  return {
    id,
    offerId: 'offer',
    versionNo: 1,
    priceComponent: 'base',
    partyBasis: 'unit',
    occupancyCode: 'any',
    priceUnit: 'per_night',
    amountKind: 'sampled_estimate',
    amount: 100,
    currency: 'USD',
    taxInclusion: 'inclusive',
    effectiveFrom: '2027-01-01',
    effectiveUntil: null,
    verificationStatus: 'unverified',
    rateOrigin: 'automated_observation',
    ...overrides,
  };
}

function unit(overrides: Partial<AccommodationUnitView> = {}): AccommodationUnitView {
  return {
    id: 'room',
    placeId: 'resort',
    slug: 'deluxe',
    nameEn: 'Deluxe Room',
    unitKind: 'room',
    maxOccupancy: 2,
    maxAdults: 2,
    maxChildren: 0,
    poolAccess: 'unknown',
    verifiedPrivatePoolVilla: false,
    ...overrides,
  };
}

function option(
  u: AccommodationUnitView,
  amount: number | null,
  extras: Partial<StayOptionInput> = {},
  origin: RateOrigin = 'automated_observation',
): StayOptionInput {
  return {
    unit: u,
    offerCode: `${u.id}-offer`,
    availabilityStatus: 'available',
    baseByNight: new Map(
      nights.map((night) => [
        night,
        rate(`${u.id}-${night}`, {
          amount,
          amountKind: amount == null ? 'unknown' : origin === 'supplier_confirmed' ? 'supplier_provided' : 'sampled_estimate',
          rateOrigin: origin,
        }),
      ]),
    ),
    cleaning: null,
    mandatoryFees: [],
    ...extras,
  };
}

const villa = unit({
  id: 'villa',
  slug: 'pool-villa',
  nameEn: 'Two-Bedroom Pool Villa',
  unitKind: 'whole_unit',
  maxOccupancy: 4,
  maxAdults: 4,
  maxChildren: 2,
  poolAccess: 'private_exclusive',
  verifiedPrivatePoolVilla: true,
});

test('a group villa is priced once for the party and stay, rooms are multiplied', () => {
  const party = { adults: 4, children: 0 };
  const result = compareStayOptions(
    { party, ...stay, requireVerifiedPrivatePoolVilla: false },
    [
      option(villa, 350, {
        cleaning: rate('clean', { priceComponent: 'cleaning_fee', priceUnit: 'per_stay', amount: 60 }),
      }),
      option(unit(), 120),
    ],
  );
  const villaResult = result.results.find((r) => r.unitId === 'villa')!;
  const roomResult = result.results.find((r) => r.unitId === 'room')!;
  assert.equal(villaResult.unitsNeeded, 1);
  assert.equal(villaResult.totalAmount, '1110.00');
  assert.equal(villaResult.basis, 'whole_unit_for_party_and_stay');
  assert.equal(roomResult.unitsNeeded, 2);
  assert.equal(roomResult.totalAmount, '720.00');
  assert.equal(roomResult.basis, 'rooms_for_party_and_stay');
  assert.deepEqual(result.ranked, ['room', 'villa']);
});

test('private-pool requirement excludes rooms, shared pools, and unverified villas', () => {
  const party = { adults: 2, children: 0 };
  const sharedPool = unit({ id: 'shared', poolAccess: 'shared_only' });
  const unverifiedVilla = { ...villa, id: 'unverified', poolAccess: 'unknown' as const, verifiedPrivatePoolVilla: false };
  const result = compareStayOptions(
    { party, ...stay, requireVerifiedPrivatePoolVilla: true },
    [option(villa, 350), option(unit(), 80), option(sharedPool, 70), option(unverifiedVilla, 150)],
  );
  assert.deepEqual(result.ranked, ['villa']);
  assert.ok(result.results.find((r) => r.unitId === 'room')!.blockers.includes('room_is_not_a_private_pool_villa'));
  assert.ok(result.results.find((r) => r.unitId === 'shared')!.blockers.includes('room_is_not_a_private_pool_villa'));
  assert.ok(result.results.find((r) => r.unitId === 'unverified')!.blockers.includes('not_verified_private_pool_villa'));
  assert.equal(result.results.find((r) => r.unitId === 'unverified')!.eligible, false);
  assert.equal(result.results.find((r) => r.unitId === 'unverified')!.totalAmount, '450.00');
});

test('unknown nights, unknown tax, and mixed currency are never comparable', () => {
  const party = { adults: 2, children: 0 };
  const unknown = priceStayOption({ party, ...stay, requireVerifiedPrivatePoolVilla: false }, option(villa, null));
  assert.equal(unknown.totalAmount, null);
  assert.equal(unknown.priceKind, 'unknown');
  assert.equal(unknown.comparable, false);

  const taxUnknown = option(villa, 300);
  for (const [night, r] of taxUnknown.baseByNight) {
    taxUnknown.baseByNight.set(night, { ...r!, taxInclusion: 'unknown' });
  }
  const taxResult = priceStayOption({ party, ...stay, requireVerifiedPrivatePoolVilla: false }, taxUnknown);
  assert.equal(taxResult.totalAmount, '900.00');
  assert.equal(taxResult.comparable, false);
  assert.ok(taxResult.blockers.includes('tax_unknown'));

  const mixed = option(villa, 300, {
    cleaning: rate('clean', { priceComponent: 'cleaning_fee', priceUnit: 'per_stay', amount: 500000, currency: 'IDR' }),
  });
  const mixedResult = priceStayOption({ party, ...stay, requireVerifiedPrivatePoolVilla: false }, mixed);
  assert.equal(mixedResult.totalAmount, null);
  assert.ok(mixedResult.blockers.includes('mixed_source_currency'));
});

test('fees count once per booking, per booked unit, or per guest', () => {
  const party = { adults: 4, children: 0 };
  const result = priceStayOption(
    { party, ...stay, requireVerifiedPrivatePoolVilla: false },
    option(unit(), 100, {
      cleaning: rate('clean', { priceComponent: 'cleaning_fee', priceUnit: 'per_stay', amount: 20 }),
      mandatoryFees: [
        rate('resort-fee', { priceComponent: 'mandatory_fee', partyBasis: 'group', priceUnit: 'per_stay', amount: 15 }),
        rate('city-tax', { priceComponent: 'mandatory_fee', partyBasis: 'adult', priceUnit: 'per_night', amount: 2 }),
      ],
    }),
  );
  assert.equal(result.unitsNeeded, 2);
  assert.deepEqual(
    result.lines.filter((line) => line.component !== 'base').map((line) => [line.rateVersionId, line.quantity, line.amount]),
    [
      ['clean', 2, '40.00'],
      ['resort-fee', 1, '15.00'],
      ['city-tax', 12, '24.00'],
    ],
  );
  assert.equal(result.totalAmount, '679.00');
});

test('estimates and manual prices are not supplier confirmation', () => {
  const party = { adults: 2, children: 0 };
  const manual = priceStayOption(
    { party, ...stay, requireVerifiedPrivatePoolVilla: true },
    option(villa, 350, {}, 'manual_override'),
  );
  assert.equal(manual.priceKind, 'estimate');
  assert.equal(manual.manualOverrideLines, 3);
  assert.equal(manual.reservable, false);
  assert.ok(manual.blockers.includes('supplier_confirmation_required'));

  const confirmed = priceStayOption(
    { party, ...stay, requireVerifiedPrivatePoolVilla: true },
    option(villa, 350, {}, 'supplier_confirmed'),
  );
  assert.equal(confirmed.priceKind, 'supplier_confirmed');
  assert.equal(confirmed.reservable, true);
});

test('a party too large for a villa or a room set is ineligible, not resized', () => {
  const tooLarge = priceStayOption(
    { party: { adults: 6, children: 0 }, ...stay, requireVerifiedPrivatePoolVilla: false },
    option(villa, 350),
  );
  assert.equal(tooLarge.unitsNeeded, null);
  assert.equal(tooLarge.eligible, false);
  assert.ok(tooLarge.blockers.includes('party_exceeds_unit_occupancy'));

  const childInAdultsOnlyRoom = priceStayOption(
    { party: { adults: 2, children: 1 }, ...stay, requireVerifiedPrivatePoolVilla: false },
    option(unit(), 100),
  );
  assert.ok(childInAdultsOnlyRoom.blockers.includes('room_does_not_accept_children'));
});

test('whole-unit night rate precedence: manual override, then party code, then whole, then any', () => {
  const party = rate('party', { occupancyCode: '4a', amount: 400 });
  const whole = rate('whole', { occupancyCode: 'whole', amount: 380 });
  const any = rate('any', { occupancyCode: 'any', amount: 360 });
  const manualWhole = rate('manual-whole', {
    occupancyCode: 'whole', amount: 350, amountKind: 'supplier_provided', rateOrigin: 'manual_override',
  });
  const manualAny = rate('manual-any', {
    occupancyCode: 'any', amount: 340, amountKind: 'supplier_provided', rateOrigin: 'manual_override',
  });

  assert.deepEqual(chooseWholeUnitNightRate(party, [whole, any]), { rate: party, ambiguous: false });
  assert.deepEqual(chooseWholeUnitNightRate(null, [whole, null]), { rate: whole, ambiguous: false });
  assert.deepEqual(chooseWholeUnitNightRate(null, [null, any]), { rate: any, ambiguous: false });
  assert.deepEqual(chooseWholeUnitNightRate(null, [null, null]), { rate: null, ambiguous: false });
  // Generic codes that disagree leave the night unpriced; agreeing ones pick `whole`.
  assert.deepEqual(chooseWholeUnitNightRate(null, [whole, any]), { rate: null, ambiguous: true });
  const sameAsWhole = rate('any-same', { occupancyCode: 'any', amount: 380 });
  assert.deepEqual(chooseWholeUnitNightRate(null, [whole, sameAsWhole]), { rate: whole, ambiguous: false });
  // An approved manual override beats a party rate on another code.
  assert.deepEqual(chooseWholeUnitNightRate(party, [manualWhole, any]), { rate: manualWhole, ambiguous: false });
  assert.deepEqual(chooseWholeUnitNightRate(party, [manualWhole, manualAny]), { rate: null, ambiguous: true });
  const manualParty = rate('manual-party', { ...manualWhole, id: 'manual-party', occupancyCode: '4a' });
  assert.deepEqual(chooseWholeUnitNightRate(manualParty, [manualWhole, any]), { rate: manualParty, ambiguous: false });
  // Generic rows that are not unit-basis per-night base rates never apply.
  const perStay = rate('per-stay', { occupancyCode: 'whole', priceUnit: 'per_stay' });
  const perAdult = rate('per-adult', { occupancyCode: 'any', partyBasis: 'adult' });
  assert.deepEqual(chooseWholeUnitNightRate(null, [perStay, perAdult]), { rate: null, ambiguous: false });
});

test('an ambiguous night is reported and leaves the option without a total', () => {
  const baseByNight = new Map(nights.map((night) => [night, rate(`v-${night}`, { occupancyCode: 'whole', amount: 300 })]));
  baseByNight.set(nights[1]!, null);
  const result = priceStayOption(
    { party: { adults: 4, children: 0 }, ...stay, requireVerifiedPrivatePoolVilla: false },
    { ...option(villa, 300), baseByNight, ambiguousNights: [nights[1]!] },
  );
  assert.equal(result.totalAmount, null);
  assert.equal(result.priceKind, 'unknown');
  assert.equal(result.comparable, false);
  assert.ok(result.blockers.includes(`ambiguous_rate:${nights[1]}`));
  assert.ok(!result.blockers.includes(`missing_rate:${nights[1]}`));
  assert.equal(result.lines[0]!.occupancyCode, 'whole');
});
