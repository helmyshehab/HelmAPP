import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calculateUbudDraftQuote,
  ubudQuoteRateVersion,
} from '../src/modules/trip_builder/domain/ubud-draft-quote';
import { AppException } from '../src/common/errors/app.exception';

function singleStopConstraints() {
  return {
    kind: 'ubud_trip_preview',
    version: 1,
    answers: {
      destination: 'ubud',
      travelerCount: 2,
      nights: 2,
    },
    selections: {
      flightId: 'economy-example',
      hotelSlug: 'ubud-village-hotel',
      includedActivitySlugs: ['ubud-sacred-monkey-forest'],
    },
    itinerary: {
      days: [
        { dayNumber: 1, stopSlugs: ['ubud-sacred-monkey-forest'] },
        { dayNumber: 2, stopSlugs: [] },
      ],
    },
  };
}

test('single-stop Ubud draft quote still calculates lodging × nights', () => {
  const quote = calculateUbudDraftQuote(singleStopConstraints());
  assert.equal(quote.nights, 2);
  assert.equal(quote.lodgingTotalEgp, 4500 * 2);
  assert.equal(quote.rateVersion, ubudQuoteRateVersion);
  assert.equal(quote.lodgingLineItems.length, 1);
  assert.equal(quote.lodgingLineItems[0]?.lodgingSlug, 'ubud-village-hotel');
});

test('multi-stop overnightStops price each stay and reconcile lodging total', () => {
  const constraints = singleStopConstraints();
  constraints.answers.nights = 6;
  constraints.itinerary.days = [
    { dayNumber: 1, stopSlugs: ['ubud-sacred-monkey-forest'] },
    { dayNumber: 2, stopSlugs: ['canggu-echo-beach'] },
    { dayNumber: 3, stopSlugs: [] },
    { dayNumber: 4, stopSlugs: [] },
    { dayNumber: 5, stopSlugs: ['seminyak-petitenget-beach'] },
    { dayNumber: 6, stopSlugs: [] },
  ];
  (constraints.selections as Record<string, unknown>).overnightStops = [
    {
      id: 'seg-ubud',
      lodgingSlug: 'ubud-village-hotel',
      fromNight: 1,
      toNight: 3,
      areaLabel: 'Ubud',
    },
    {
      id: 'seg-uluwatu',
      lodgingSlug: 'uluwatu-alila-villas',
      fromNight: 4,
      toNight: 6,
      areaLabel: 'Uluwatu',
    },
  ];

  const quote = calculateUbudDraftQuote(constraints);
  assert.equal(quote.lodgingLineItems.length, 2);
  assert.equal(quote.lodgingLineItems[0]?.amountEgp, 4500 * 3);
  assert.equal(quote.lodgingLineItems[1]?.amountEgp, 12000 * 3);
  assert.equal(quote.lodgingTotalEgp, 4500 * 3 + 12000 * 3);
  assert.equal(
    quote.lodgingTotalEgp,
    quote.lodgingLineItems.reduce((sum, line) => sum + line.amountEgp, 0),
  );
  assert.equal(quote.transferTotalEgp, 1500);
});

test('missing lodging rate names the stay and blocks pricing', () => {
  const constraints = singleStopConstraints();
  constraints.answers.nights = 4;
  constraints.selections.includedActivitySlugs = [];
  constraints.itinerary.days = [
    { dayNumber: 1, stopSlugs: [] },
    { dayNumber: 2, stopSlugs: [] },
    { dayNumber: 3, stopSlugs: [] },
    { dayNumber: 4, stopSlugs: [] },
  ];
  (constraints.selections as Record<string, unknown>).overnightStops = [
    {
      id: 'seg-ubud',
      lodgingSlug: 'ubud-village-hotel',
      fromNight: 1,
      toNight: 2,
    },
    {
      id: 'seg-unknown',
      lodgingSlug: 'canggu-unknown-hotel',
      fromNight: 3,
      toNight: 4,
    },
  ];

  assert.throws(
    () => calculateUbudDraftQuote(constraints),
    (err: unknown) =>
      err instanceof AppException &&
      String(err.detail ?? '').includes('canggu-unknown-hotel'),
  );
});
