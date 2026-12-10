import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  PHUKET_NIGHTLIFE_DURATION_DEFAULTS,
  findExistingNightlifeVenue,
  nightlifeSeedSchema,
  normalizeVenueName,
  type NightlifeMatchRow,
} from '../src/modules/catalog/domain/nightlife-seed.ts';

const seedPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../data/imports/thailand/phuket/nightlife-seed.v1.json',
);

test('normalized nightlife names fold accents and punctuation', () => {
  assert.equal(normalizeVenueName('Café del Mar Phuket'), 'cafe del mar phuket');
  assert.equal(normalizeVenueName('  Illuzion   Phuket '), 'illuzion phuket');
});

test('slug and external key match before name; same name other city does not', () => {
  const existing: NightlifeMatchRow[] = [
    {
      placeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      externalKey: 'manual:phuket:other',
      googlePlaceId: 'ChIJ-nightlife',
      destinationId: 'dest-phuket',
      cityId: 'city-phuket',
      normalizedName: 'other club',
      slug: 'other-club',
    },
    {
      placeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      externalKey: 'manual:phuket:illuzion-phuket',
      googlePlaceId: null,
      destinationId: 'dest-phuket',
      cityId: 'city-phuket',
      normalizedName: 'illuzion phuket',
      slug: 'illuzion-phuket',
    },
  ];

  const byGoogle = findExistingNightlifeVenue(
    {
      googlePlaceId: 'ChIJ-nightlife',
      externalKey: 'manual:phuket:new',
      destinationId: 'dest-phuket',
      cityId: 'city-phuket',
      nameEn: 'Brand new',
      slug: 'brand-new',
    },
    existing,
  );
  assert.equal(byGoogle?.placeId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

  const bySlug = findExistingNightlifeVenue(
    {
      googlePlaceId: null,
      externalKey: 'manual:phuket:fresh-key',
      destinationId: 'dest-phuket',
      cityId: 'city-phuket',
      nameEn: 'Illuzion Phuket',
      slug: 'illuzion-phuket',
    },
    existing,
  );
  assert.equal(bySlug?.placeId, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

  const otherCity = findExistingNightlifeVenue(
    {
      googlePlaceId: null,
      externalKey: 'manual:phuket:fresh-key',
      destinationId: 'dest-phuket',
      cityId: 'city-other',
      nameEn: 'Illuzion Phuket',
      slug: 'illuzion-other',
    },
    existing,
  );
  assert.equal(otherCity, null);
});

test('helm.nightlife.seed.v1 Phuket file validates with nine pending venues', () => {
  const raw = JSON.parse(readFileSync(seedPath, 'utf8'));
  const parsed = nightlifeSeedSchema.safeParse(raw);
  assert.equal(parsed.success, true, parsed.success ? '' : JSON.stringify(parsed.error.issues));
  if (!parsed.success) return;
  assert.equal(parsed.data.venues.length, 9);
  for (const venue of parsed.data.venues) {
    assert.equal(venue.publicationStatus, 'pending_review');
    assert.equal(venue.priceIsEstimated ?? true, true);
    assert.equal(venue.rating ?? null, null);
  }
  const shelter = parsed.data.venues.find((venue) => venue.slug === 'shelter-phuket');
  assert.equal(shelter?.parentPlaceSlug, 'illuzion-phuket');
  assert.equal(shelter?.eventDependentHours, true);
  const yona = parsed.data.venues.find((venue) => venue.slug === 'yona-beach-club-phuket');
  assert.equal(yona?.areaSlug ?? null, null);
  assert.equal(yona?.boatTransferRequired, true);
});

test('seed re-parse is idempotent on external keys and slugs', () => {
  const raw = JSON.parse(readFileSync(seedPath, 'utf8'));
  const first = nightlifeSeedSchema.parse(raw);
  const second = nightlifeSeedSchema.parse(raw);
  assert.deepEqual(
    first.venues.map((venue) => venue.externalKey).sort(),
    second.venues.map((venue) => venue.externalKey).sort(),
  );
  assert.deepEqual(
    first.venues.map((venue) => venue.slug).sort(),
    second.venues.map((venue) => venue.slug).sort(),
  );
  assert.equal(new Set(first.venues.map((venue) => venue.slug)).size, 9);
});

test('Phuket nightlife duration defaults cover the nine flagship slugs', () => {
  assert.equal(PHUKET_NIGHTLIFE_DURATION_DEFAULTS['illuzion-phuket'], 210);
  assert.equal(PHUKET_NIGHTLIFE_DURATION_DEFAULTS['baba-nest-phuket'], 120);
  assert.equal(Object.keys(PHUKET_NIGHTLIFE_DURATION_DEFAULTS).length, 9);
});

test('partial spend / entry fee pairs are rejected', () => {
  const parsed = nightlifeSeedSchema.safeParse({
    formatVersion: 'helm.nightlife.seed.v1',
    venues: [
      {
        externalKey: 'manual:phuket:example',
        destinationSlug: 'phuket',
        countryCode: 'TH',
        citySlug: 'phuket',
        venueType: 'nightclub',
        slug: 'example',
        nameEn: 'Example',
        averageSpendMinMinor: 100,
        averageSpendMaxMinor: null,
        priceCurrency: null,
      },
    ],
  });
  assert.equal(parsed.success, false);
});
