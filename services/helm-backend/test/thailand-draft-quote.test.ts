import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateUbudDraftQuote, type CatalogQuoteRates } from '../src/modules/trip_builder/domain/ubud-draft-quote';

const draft = {
  kind: 'trip_preview',
  version: 1,
  answers: { destination: 'thailand', nights: 6, travelerCount: 2 },
  selections: {
    flightId: 'thailand-economy-demo',
    hotelSlug: 'bangkok-hotel',
    includedActivitySlugs: ['bangkok-cooking'],
    overnightStops: [
      { id: 'bangkok', lodgingSlug: 'bangkok-hotel', fromNight: 1, toNight: 3 },
      { id: 'phuket', lodgingSlug: 'phuket-hotel', fromNight: 4, toNight: 6 },
    ],
  },
  itinerary: {
    days: Array.from({ length: 6 }, (_, i) => ({
      dayNumber: i + 1,
      stopSlugs: i === 1 ? ['bangkok-cooking'] : [],
    })),
  },
};

function rates(phuketRate: number): CatalogQuoteRates {
  return {
    flights: new Map([['thailand-economy-demo', 16000]]),
    stays: new Map([
      ['bangkok-hotel', { amountEgp: 4000, name: 'Bangkok Hotel', area: 'bangkok', areaName: 'Bangkok' }],
      ['phuket-hotel', { amountEgp: phuketRate, name: 'Phuket Hotel', area: 'phuket', areaName: 'Phuket' }],
    ]),
    activities: new Map([['bangkok-cooking', 1800]]),
  };
}

test('Thailand prices each stay and optional activity with the shared calculator', () => {
  const before = calculateUbudDraftQuote(draft, rates(6000));
  assert.deepEqual(before.lodgingLineItems.map((item) => [
    item.propertyName, item.fromNight, item.toNight, item.amountEgp,
  ]), [
    ['Bangkok Hotel', 1, 3, 12000],
    ['Phuket Hotel', 4, 6, 18000],
  ]);
  assert.equal(before.flightTotalEgp, 32000);
  assert.equal(before.activitiesTotalEgp, 3600);
  assert.equal(before.transferTotalEgp, 0);
  assert.equal(before.totalEgp, 65600);

  const updated = calculateUbudDraftQuote(draft, rates(7000));
  assert.equal(updated.totalEgp, 68600);
  assert.equal(before.totalEgp, 65600);
});

test('Thailand rejects missing prices and stays assigned to the wrong area', () => {
  assert.throws(() => calculateUbudDraftQuote(draft), { detail: 'Each Thailand stay must have a published property and demo rate' });
  const wrongArea = structuredClone(draft);
  wrongArea.selections.overnightStops[1]!.id = 'krabi';
  assert.throws(() => calculateUbudDraftQuote(wrongArea, rates(6000)), { detail: 'Each Thailand stay must have a published property and demo rate' });
  assert.throws(() => calculateUbudDraftQuote(draft, {
    ...rates(6000), activities: new Map(),
  }), { detail: 'No demo rate for the selected activity' });
});
