import assert from 'node:assert/strict';
import test from 'node:test';
import { diningPublishReadiness } from '../src/modules/catalog/domain/dining-publish-bar.ts';

test('dining publish bar requires pin, hours, and source url', () => {
  const ok = diningPublishReadiness({
    latitude: 7.9,
    longitude: 98.3,
    openingHours: { daily: { start: '10:00', end: '21:00' } },
    sourceUrls: ['https://example.com'],
    googleRating: null,
    ratingSourced: false,
  });
  assert.equal(ok.ok, true);
  const bad = diningPublishReadiness({
    latitude: null,
    longitude: null,
    openingHours: null,
    sourceUrls: [],
    googleRating: 4.5,
    ratingSourced: false,
  });
  assert.deepEqual(bad.reasons.sort(), ['missing_pin', 'missing_representable_hours', 'missing_source_url', 'rating_without_source'].sort());
});