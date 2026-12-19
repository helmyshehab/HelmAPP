import assert from 'node:assert/strict';
import test from 'node:test';
import {
  baliStayMockRequest,
  composeBaliStayQuote,
  travelerBaliStayQuote,
  type BaliStayCandidate,
} from '../src/modules/planner/domain/bali-stay-mock.ts';
import type { StayOptionResult } from '../src/modules/pricing/domain/stay-comparison.ts';

const request = baliStayMockRequest.parse({ destination: 'seminyak', checkIn: '2027-03-12', checkOut: '2027-03-15', adults: 2 });

function stay(unitId: string, overrides: Partial<StayOptionResult> = {}): StayOptionResult {
  return {
    unitId, placeId: 'place-' + unitId, unitKind: 'room', offerCode: 'MOCK-' + unitId,
    basis: 'rooms_for_party_and_stay', unitsNeeded: 1, nights: 3, currency: 'EGP', totalAmount: '12000.00',
    lines: [{ component: 'base', label: 'Night', rateVersionId: 'rv-' + unitId, rateOrigin: 'supplier_confirmed',
      occupancyCode: '2a', quantity: 1, unitAmount: '4000.00', amount: '4000.00' }],
    priceKind: 'supplier_confirmed', manualOverrideLines: 0, taxStatus: 'included', verifiedPrivatePoolVilla: false,
    eligible: true, comparable: true, reservable: true, blockers: [], ...overrides,
  };
}

function candidate(unitId: string, transferMinor: number | null, overrides: Partial<StayOptionResult> = {}): BaliStayCandidate {
  return {
    unitId, placeId: 'place-' + unitId, placeName: 'MOCK ' + unitId, unitSlug: unitId, areaSlug: 'seminyak',
    stay: stay(unitId, overrides),
    transfers: transferMinor == null ? [] : ['airport_to_hotel', 'hotel_to_airport'].map((direction) => ({
      areaRateId: `${unitId}-${direction}`, direction, totalMinor: transferMinor, currency: 'EGP', vehicle: 'MOCK sedan',
    })),
  };
}

test('Bali mock quote: only complete MOCK EGP packages are recommended or payable', () => {
  const quote = composeBaliStayQuote([
    candidate('a', 90_000),
    candidate('b', 120_000, { totalAmount: '15000.00' }),
    candidate('real', 10_000, { offerCode: 'BAR', totalAmount: '100.00' }),
    candidate('idr', 10_000, { currency: 'IDR', totalAmount: '100.00' }),
    candidate('estimate', 10_000, { reservable: false, priceKind: 'estimate', blockers: ['supplier_confirmation_required'] }),
    candidate('no-transfer', null, { totalAmount: '100.00' }),
  ], request);
  assert.equal(quote.recommendedUnitId, 'a');
  assert.equal(quote.packageTotal?.totalMinor, 1_380_000);
  const missing = Object.fromEntries(quote.optionCosts.map((row) => [row.unitId, row.missing]));
  assert.deepEqual(missing.real, ['not_mock_supplier_quote']);
  assert.deepEqual(missing.idr, ['stay_currency_not_egp']);
  assert.deepEqual(missing.estimate, ['stay_not_supplier_confirmed', 'stay:supplier_confirmation_required']);
  assert.deepEqual(missing['no-transfer'], [
    'missing_airport_transfer:airport_to_hotel', 'missing_airport_transfer:hotel_to_airport',
  ]);
  const delta = Object.fromEntries(quote.hotelOptions.map((row) => [row.unitId, row.upgradeDeltaMinor]));
  assert.deepEqual(delta, { a: 0, b: 360_000, real: null, idr: null, estimate: null, 'no-transfer': null });
});

test('Bali mock quote: an upgrade needs acceptance and an incomplete selection has no total', () => {
  const candidates = [candidate('a', 90_000), candidate('b', 120_000, { totalAmount: '15000.00' }), candidate('x', null)];
  const upgrade = composeBaliStayQuote(candidates, { ...request, selectedUnitId: 'b' });
  assert.equal(upgrade.packageTotal?.upgradeAcceptanceRequired, true);
  assert.equal(upgrade.packageTotal?.checkoutAllowed, false);
  const accepted = composeBaliStayQuote(candidates, { ...request, selectedUnitId: 'b', acceptUpgrade: true });
  assert.equal(accepted.packageTotal?.checkoutAllowed, true);
  const incomplete = composeBaliStayQuote(candidates, { ...request, selectedUnitId: 'x' });
  assert.equal(incomplete.complete, false);
  assert.equal(incomplete.packageTotal, null);
  assert.deepEqual(incomplete.lines, []);
  const unknown = composeBaliStayQuote(candidates, { ...request, selectedUnitId: '00000000-0000-4000-8000-000000000000' });
  assert.deepEqual(unknown.missing, ['selected_stay_not_offered']);
  const traveler = travelerBaliStayQuote(accepted);
  assert.equal('lines' in traveler, false);
  assert.equal('optionCosts' in traveler, false);
  assert.equal(traveler.packageTotal?.totalMinor, 1_740_000);
});
