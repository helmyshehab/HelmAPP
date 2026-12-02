import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateDeterministicEstimate } from '../src/modules/pricing/domain/estimate-calculator.ts';
import type {
  AccommodationUnitView,
  CommercialSettingsView,
  MonthlyProfileView,
  OfferRateView,
  OfferView,
} from '../src/modules/pricing/domain/estimate-types.ts';

const settings: CommercialSettingsView = {
  id: '11111111-1111-1111-1111-111111111111',
  versionNo: 1,
  marketCode: 'EG_OUTBOUND',
  displayCurrency: 'THB',
  grossMarginRate: '0.2',
  applyMargin: false,
  marginSignedOff: false,
  taxRate: '0',
  applyTax: false,
  taxSignedOff: false,
  roundingMode: 'half_up',
  roundingMinorUnits: 2,
  calculationVersion: 'estimate-calc-v1',
};

const unit: AccommodationUnitView = {
  id: '22222222-2222-2222-2222-222222222222',
  placeId: '33333333-3333-3333-3333-333333333333',
  slug: 'deluxe-room',
  nameEn: 'Deluxe Room',
  unitKind: 'room',
  maxOccupancy: 3,
  maxAdults: 2,
  maxChildren: 1,
};

function profile(
  yearMonth: string,
  mean: number,
  cleaning?: number,
): MonthlyProfileView {
  return {
    id: `prof-${yearMonth}`,
    accommodationUnitId: unit.id,
    yearMonth,
    occupancyCode: '2a',
    priceUnit: 'per_night',
    currency: 'THB',
    profileKind: 'sampled_estimate',
    versionNo: 1,
    amountMin: mean - 100,
    amountMean: mean,
    amountMax: mean + 100,
    sampleCount: 5,
    observationFingerprint: `fp-${yearMonth}-${mean}`,
    taxInclusion: 'exclusive',
    mandatoryCleaningFee: cleaning ?? null,
    cleaningFeeCurrency: cleaning != null ? 'THB' : null,
    effectiveFrom: '2000-01-01',
    effectiveUntil: null,
    verificationStatus: 'manual_verified',
  };
}

test('cross-month nights + one cleaning fee', () => {
  const stayProfilesByMonth = new Map([
    ['2026-01-01', profile('2026-01-01', 3000, 500)],
    ['2026-02-01', profile('2026-02-01', 3500)],
  ]);
  const result = calculateDeterministicEstimate({
    input: {
      party: { adults: 2, children: 0 },
      stay: {
        checkIn: '2026-01-30',
        checkOut: '2026-02-02',
        placeId: unit.placeId,
        accommodationUnitId: unit.id,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-01-15',
      displayCurrency: 'THB',
    },
    settings,
    fxByCurrency: new Map(),
    inventory: { unit, stayProfilesByMonth, experiences: [] },
  });

  assert.equal(result.completeness.isComplete, true);
  assert.equal(result.totals.groupSubtotalMinor, 1_000_000);
  assert.equal(result.lineItems.filter((l) => l.kind === 'cleaning_fee').length, 1);
  assert.ok(result.lineItems.every((l) => l.sourceAmount !== undefined));
});

test('explicit free vs unknown experience price', () => {
  const freeOffer: OfferView = {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    experienceId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    accommodationUnitId: null,
    availabilityStatus: 'available',
    isActive: true,
    code: 'free-temple',
    nameEn: 'Temple Walk',
  };
  const unknownOffer: OfferView = {
    id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    experienceId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
    accommodationUnitId: null,
    availabilityStatus: 'unknown',
    isActive: true,
    code: 'mystery',
    nameEn: 'Mystery Tour',
  };
  const freeRate: OfferRateView = {
    id: 'free-rate',
    offerId: freeOffer.id,
    versionNo: 1,
    priceComponent: 'base',
    partyBasis: 'adult',
    occupancyCode: 'any',
    priceUnit: 'per_person',
    amountKind: 'explicit_free',
    amount: 0,
    currency: 'THB',
    taxInclusion: 'inclusive',
    effectiveFrom: '2026-01-01',
    effectiveUntil: null,
    verificationStatus: 'manual_verified',
  };
  const unknownRate: OfferRateView = {
    ...freeRate,
    id: 'unk-rate',
    offerId: unknownOffer.id,
    amountKind: 'unknown',
    amount: null,
  };

  const stayProfilesByMonth = new Map([['2026-03-01', profile('2026-03-01', 2000)]]);

  const complete = calculateDeterministicEstimate({
    input: {
      party: { adults: 2, children: 1 },
      stay: {
        checkIn: '2026-03-01',
        checkOut: '2026-03-02',
        placeId: unit.placeId,
        accommodationUnitId: unit.id,
        occupancyCode: '2a',
        currency: 'THB',
      },
      experiences: [{ experienceId: freeOffer.experienceId!, offerId: freeOffer.id }],
      asOfDate: '2026-03-01',
      displayCurrency: 'THB',
    },
    settings,
    fxByCurrency: new Map(),
    inventory: {
      unit,
      stayProfilesByMonth,
      experiences: [
        {
          selection: { experienceId: freeOffer.experienceId!, offerId: freeOffer.id },
          offer: freeOffer,
          adultRate: freeRate,
          childRate: { ...freeRate, id: 'free-child', partyBasis: 'child' },
          groupRate: null,
          transportRate: null,
          mandatoryFees: [],
        },
      ],
    },
  });
  assert.equal(complete.completeness.isComplete, true);

  const incomplete = calculateDeterministicEstimate({
    input: {
      party: { adults: 2, children: 0 },
      stay: {
        checkIn: '2026-03-01',
        checkOut: '2026-03-02',
        placeId: unit.placeId,
        accommodationUnitId: unit.id,
        occupancyCode: '2a',
        currency: 'THB',
      },
      experiences: [{ experienceId: unknownOffer.experienceId!, offerId: unknownOffer.id }],
      asOfDate: '2026-03-01',
      displayCurrency: 'THB',
    },
    settings,
    fxByCurrency: new Map(),
    inventory: {
      unit,
      stayProfilesByMonth,
      experiences: [
        {
          selection: {
            experienceId: unknownOffer.experienceId!,
            offerId: unknownOffer.id,
          },
          offer: unknownOffer,
          adultRate: unknownRate,
          childRate: null,
          groupRate: null,
          transportRate: null,
          mandatoryFees: [],
        },
      ],
    },
  });
  assert.equal(incomplete.completeness.isComplete, false);
  assert.equal(incomplete.completeness.hardBudgetEligible, false);
});

test('missing month leaves estimate incomplete', () => {
  const result = calculateDeterministicEstimate({
    input: {
      party: { adults: 1, children: 0 },
      stay: {
        checkIn: '2026-04-01',
        checkOut: '2026-04-03',
        placeId: unit.placeId,
        accommodationUnitId: unit.id,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-04-01',
      displayCurrency: 'THB',
    },
    settings,
    fxByCurrency: new Map(),
    inventory: {
      unit,
      stayProfilesByMonth: new Map([['2026-04-01', null]]),
      experiences: [],
    },
  });
  assert.equal(result.completeness.isComplete, false);
});

test('occupancy validation rejects oversized party', () => {
  assert.throws(
    () =>
      calculateDeterministicEstimate({
        input: {
          party: { adults: 3, children: 0 },
          stay: {
            checkIn: '2026-03-01',
            checkOut: '2026-03-02',
            placeId: unit.placeId,
            accommodationUnitId: unit.id,
            occupancyCode: '2a',
            currency: 'THB',
          },
          displayCurrency: 'THB',
        },
        settings,
        fxByCurrency: new Map(),
        inventory: {
          unit,
          stayProfilesByMonth: new Map([['2026-03-01', profile('2026-03-01', 1000)]]),
          experiences: [],
        },
      }),
    (err: unknown) =>
      /max_adults/.test(String((err as { detail?: string }).detail ?? err)),
  );
});

function stayOffer(id: string): OfferView {
  return {
    id,
    experienceId: null,
    accommodationUnitId: unit.id,
    availabilityStatus: 'available',
    isActive: true,
    code: 'bar',
    nameEn: 'BAR',
  };
}

function baseRate(
  offerId: string,
  amount: number,
  priceUnit: OfferRateView['priceUnit'],
  id = `rate-${amount}-${priceUnit}`,
): OfferRateView {
  return {
    id,
    offerId,
    versionNo: 1,
    priceComponent: 'base',
    partyBasis: 'unit',
    occupancyCode: '2a',
    priceUnit,
    amountKind: 'supplier_provided',
    amount,
    currency: 'THB',
    taxInclusion: 'exclusive',
    effectiveFrom: '2026-01-01',
    effectiveUntil: null,
    verificationStatus: 'manual_verified',
  };
}

test('per-night offer charges each night; per-stay charges once', () => {
  const offer = stayOffer('offer-night');
  const nightly = baseRate(offer.id, 1000, 'per_night');
  const perNight = calculateDeterministicEstimate({
    input: {
      party: { adults: 2, children: 0 },
      stay: {
        checkIn: '2026-06-01',
        checkOut: '2026-06-03',
        placeId: unit.placeId,
        accommodationUnitId: unit.id,
        offerId: offer.id,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-05-01',
      displayCurrency: 'THB',
    },
    settings,
    fxByCurrency: new Map(),
    inventory: {
      unit,
      stayProfilesByMonth: new Map(),
      stayOfferRates: {
        offer,
        baseByNight: new Map([
          ['2026-06-01', nightly],
          ['2026-06-02', { ...nightly, id: 'rate-n2' }],
        ]),
        cleaning: null,
        mandatoryFees: [],
        transport: null,
      },
      experiences: [],
    },
  });
  assert.equal(perNight.totals.groupSubtotalMinor, 200_000);

  const stayOfferId = 'offer-stay';
  const offerStay = stayOffer(stayOfferId);
  const once = baseRate(stayOfferId, 1000, 'per_stay');
  const perStay = calculateDeterministicEstimate({
    input: {
      party: { adults: 2, children: 0 },
      stay: {
        checkIn: '2026-06-01',
        checkOut: '2026-06-03',
        placeId: unit.placeId,
        accommodationUnitId: unit.id,
        offerId: stayOfferId,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-05-01',
      displayCurrency: 'THB',
    },
    settings,
    fxByCurrency: new Map(),
    inventory: {
      unit,
      stayProfilesByMonth: new Map(),
      stayOfferRates: {
        offer: offerStay,
        baseByNight: new Map([
          ['2026-06-01', once],
          ['2026-06-02', { ...once, id: 'rate-s2' }],
        ]),
        cleaning: null,
        mandatoryFees: [],
        transport: null,
      },
      experiences: [],
    },
  });
  assert.equal(perStay.totals.groupSubtotalMinor, 100_000);
  assert.equal(perStay.lineItems.filter((l) => l.key.startsWith('stay.')).length, 1);
});

test('unsupported accommodation price unit is rejected', () => {
  const offer = stayOffer('offer-person');
  const bad = baseRate(offer.id, 1000, 'per_person');
  assert.throws(
    () =>
      calculateDeterministicEstimate({
        input: {
          party: { adults: 2, children: 0 },
          stay: {
            checkIn: '2026-06-01',
            checkOut: '2026-06-02',
            placeId: unit.placeId,
            accommodationUnitId: unit.id,
            offerId: offer.id,
            occupancyCode: '2a',
            currency: 'THB',
          },
          displayCurrency: 'THB',
        },
        settings,
        fxByCurrency: new Map(),
        inventory: {
          unit,
          stayProfilesByMonth: new Map(),
          stayOfferRates: {
            offer,
            baseByNight: new Map([['2026-06-01', bad]]),
            cleaning: null,
            mandatoryFees: [],
            transport: null,
          },
          experiences: [],
        },
      }),
    (err: unknown) =>
      /Unsupported accommodation price unit/.test(
        String((err as { detail?: string }).detail ?? err),
      ),
  );
});

test('USD cleaning fee on THB profile converts when FX is supplied', () => {
  const ym = '2026-07-01';
  const p: MonthlyProfileView = {
    ...profile(ym, 2000, 15),
    cleaningFeeCurrency: 'USD',
    mandatoryCleaningFee: 15,
  };
  const fx = {
    id: 'fx-usd-thb',
    baseCurrency: 'USD',
    quoteCurrency: 'THB',
    rate: '35',
    effectiveOn: '2026-01-01',
    source: 'staff_approved_sheet',
  };
  const result = calculateDeterministicEstimate({
    input: {
      party: { adults: 1, children: 0 },
      stay: {
        checkIn: '2026-07-01',
        checkOut: '2026-07-02',
        placeId: unit.placeId,
        accommodationUnitId: unit.id,
        occupancyCode: '2a',
        currency: 'THB',
      },
      asOfDate: '2026-07-01',
      displayCurrency: 'THB',
    },
    settings,
    fxByCurrency: new Map([['USD', fx]]),
    inventory: {
      unit,
      stayProfilesByMonth: new Map([[ym, p]]),
      experiences: [],
    },
  });
  assert.equal(result.completeness.isComplete, true);
  // 2000 THB + 15 USD * 35 = 2000 + 525 = 2525
  assert.equal(result.totals.groupSubtotalMinor, 252_500);
  assert.ok((result.rateVersions.fxByCurrency as Record<string, unknown>).USD);
});
