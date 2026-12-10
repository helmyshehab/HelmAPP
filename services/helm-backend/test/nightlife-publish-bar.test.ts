import assert from 'node:assert/strict';
import test from 'node:test';
import { nightlifePublishReadiness } from '../src/modules/catalog/domain/nightlife-publish-bar.ts';

test('nightlife publish bar requires pin, hours or event-dependent flag, and source url', () => {
  const ok = nightlifePublishReadiness({
    latitude: 7.89,
    longitude: 98.29,
    openingHours: { daily: { start: '21:00', end: '04:00' } },
    eventDependentHours: false,
    sourceUrls: ['https://example.com'],
    googleRating: null,
    ratingSourced: false,
  });
  assert.equal(ok.ok, true);

  const eventOk = nightlifePublishReadiness({
    latitude: 7.89,
    longitude: 98.29,
    openingHours: null,
    eventDependentHours: true,
    sourceUrls: ['https://example.com'],
    googleRating: null,
    ratingSourced: false,
  });
  assert.equal(eventOk.ok, true);

  const bad = nightlifePublishReadiness({
    latitude: null,
    longitude: null,
    openingHours: null,
    eventDependentHours: false,
    sourceUrls: [],
    googleRating: 4.5,
    ratingSourced: false,
  });
  assert.deepEqual(
    bad.reasons.sort(),
    ['missing_pin', 'missing_representable_hours', 'missing_source_url', 'rating_without_source'].sort(),
  );
});

test('estimated prices alone do not fail the nightlife publish bar', () => {
  const readiness = nightlifePublishReadiness({
    latitude: 7.9,
    longitude: 98.3,
    openingHours: { daily: { start: '17:00', end: '20:00' } },
    eventDependentHours: false,
    sourceUrls: ['https://www.sripanwa.com/'],
    googleRating: null,
    ratingSourced: false,
  });
  assert.equal(readiness.ok, true);
  assert.deepEqual(readiness.reasons, []);
});
