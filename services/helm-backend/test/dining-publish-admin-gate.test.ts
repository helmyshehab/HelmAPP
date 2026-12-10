import assert from 'node:assert/strict';
import test from 'node:test';
import { diningPublishReadiness } from '../src/modules/catalog/domain/dining-publish-bar.ts';
import { nightlifePublishReadiness } from '../src/modules/catalog/domain/nightlife-publish-bar.ts';

test('publish bars fail closed before admin can mark published', () => {
  const dining = diningPublishReadiness({
    latitude: 7.88,
    longitude: 98.39,
    openingHours: { weekly: { mon: { windows: [{ start: '10:00', end: '21:00' }] } } },
    sourceUrls: ['https://example.com'],
    googleRating: null,
    ratingSourced: false,
  });
  assert.equal(dining.ok, true);

  const nightlifeMissingPin = nightlifePublishReadiness({
    latitude: null,
    longitude: null,
    openingHours: { daily: { start: '21:00', end: '04:00' } },
    eventDependentHours: false,
    sourceUrls: ['https://example.com/club'],
    googleRating: null,
    ratingSourced: false,
  });
  assert.equal(nightlifeMissingPin.ok, false);
  assert.ok(nightlifeMissingPin.reasons.includes('missing_pin'));
});
