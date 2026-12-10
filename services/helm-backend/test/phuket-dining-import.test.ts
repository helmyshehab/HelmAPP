import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { diningDatasetReport, phuketDiningSeedFromDataset } from '../src/modules/catalog/domain/phuket-dining-import.ts';

const raw = JSON.parse(readFileSync(
  new URL('../../../data/imports/thailand/phuket/helm-phuket-dining.json', import.meta.url),
  'utf8',
));

test('Phuket dining dataset keeps THB minor units, categories, and nulls', () => {
  const seed = phuketDiningSeedFromDataset(raw);
  const report = diningDatasetReport(raw);
  assert.equal(seed.venues.length, 14);
  assert.equal(report.dishes, 60);
  assert.equal(seed.venues.every((venue) => venue.destinationSlug === 'phuket'), true);
  assert.equal(seed.venues.every((venue) => venue.publicationStatus === 'pending_review'), true);
  assert.equal(seed.venues.every((venue) => venue.mealCurrency === 'THB'), true);
  const oneChun = seed.venues.find((venue) => venue.externalKey === 'phuket-001');
  assert.equal(oneChun?.areaSlug, 'phuket-town');
  assert.equal(oneChun?.venueKind, 'hybrid');
  assert.deepEqual(oneChun?.curationCategories, ['must_visit']);
  assert.equal(oneChun?.lightMealMinor, 20000);
  assert.equal(oneChun?.standardMealMinor, 40000);
  assert.equal(oneChun?.premiumMealMinor, 70000);
  assert.equal(oneChun?.dishes?.[0]?.priceMinMinor, null);
  assert.equal(oneChun?.latitude, null);
  assert.equal(oneChun?.rating, undefined);
  const viewpoint = seed.venues.find((venue) => venue.externalKey === 'phuket-008');
  assert.equal(viewpoint?.dishes?.[0]?.priceMinMinor, 15900);
  assert.equal(viewpoint?.dishes?.[0]?.priceMaxMinor, 15900);
  assert.equal(viewpoint?.dishes?.[0]?.currency, 'THB');
  assert.equal(viewpoint?.dishes?.[0]?.verificationStatus, 'previously_reported_unverified');
  assert.equal(viewpoint?.recommendedVisitWindows, null);
  const monkeys = seed.venues.find((venue) => venue.externalKey === 'phuket-009');
  assert.deepEqual(monkeys?.recommendedVisitWindows, { daily: { start: '16:00', end: '19:00' } });
  assert.equal(seed.venues.filter((venue) => (venue.curationCategories ?? []).includes('must_visit')).length > 0, true);
  assert.equal(seed.venues.filter((venue) => (venue.curationCategories ?? []).includes('instagrammable_best_views')).length > 0, true);
  assert.equal(report.missing.rating, 14);
  assert.equal(report.missing.opening_hours, 14);
  assert.equal(report.missing.image_urls, 14);
});
