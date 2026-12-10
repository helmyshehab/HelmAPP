import assert from 'node:assert/strict';
import test from 'node:test';
import { assessThailandCommercialReadiness } from '../src/modules/planner/domain/quotes/thailand-commercial-readiness.ts';

test('combo defaults stay synthetic until live hotels+flights+transfers', () => {
  const r = assessThailandCommercialReadiness({
    hotelLiveQuotesEnabled: false,
    flightProvider: 'mock',
    hasLiveHotelLine: false,
    hasSyntheticFlightLine: true,
    hasPlanningTransferLine: true,
  });
  assert.equal(r.hotels, 'synthetic_mock');
  assert.equal(r.flights, 'synthetic_mock');
  assert.equal(r.transfers, 'planning_rate');
  assert.equal(r.liveBudgetVerified, false);
  assert.ok(r.notes.length >= 2);
});

test('liveBudgetVerified requires every layer live', () => {
  const r = assessThailandCommercialReadiness({
    hotelLiveQuotesEnabled: true,
    flightProvider: 'live',
    hasLiveHotelLine: true,
    hasSyntheticFlightLine: false,
    hasPlanningTransferLine: true,
  });
  assert.equal(r.hotels, 'live');
  assert.equal(r.flights, 'unavailable');
  assert.equal(r.liveBudgetVerified, false);
});
