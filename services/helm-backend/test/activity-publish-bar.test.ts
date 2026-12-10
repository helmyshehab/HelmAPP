import assert from 'node:assert/strict';
import test from 'node:test';
import { activityPublishReadiness } from '../src/modules/catalog/domain/activity-publish-bar.ts';

test('activity publish bar requires pin, area, hours, duration, source, and price-or-free', () => {
  const ok = activityPublishReadiness({
    latitude: 7.84,
    longitude: 98.34,
    openingHours: { daily: { start: '07:00', end: '17:00' } },
    durationMinutes: 90,
    sourceUrls: ['https://example.com/wat'],
    isClosed: false,
    hasBookableOrFreeEntry: true,
    areaId: 'area-1',
  });
  assert.equal(ok.ok, true);

  const bad = activityPublishReadiness({
    latitude: null,
    longitude: null,
    openingHours: null,
    durationMinutes: null,
    sourceUrls: [],
    isClosed: true,
    hasBookableOrFreeEntry: false,
    areaId: null,
  });
  assert.deepEqual(
    bad.reasons.sort(),
    [
      'marked_closed',
      'missing_area',
      'missing_duration',
      'missing_pin',
      'missing_price_or_free_entry',
      'missing_representable_hours',
      'missing_source_url',
    ].sort(),
  );
});
