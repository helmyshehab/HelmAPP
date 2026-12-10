import assert from 'node:assert/strict';
import test from 'node:test';
import {
  diningSeedSchema,
  findExistingDiningVenue,
  normalizeVenueName,
  type DiningMatchRow,
} from '../src/modules/catalog/domain/dining-seed.ts';

test('normalized venue names fold accents and punctuation', () => {
  assert.equal(normalizeVenueName('Café Phuket Viewpoint'), 'cafe phuket viewpoint');
  assert.equal(normalizeVenueName('  Cafe   Phuket-Viewpoint '), 'cafe phuket viewpoint');
  assert.equal(normalizeVenueName('***'), null);
});

test('google place id matches before name, and the same name in another city does not', () => {
  const existing: DiningMatchRow[] = [
    {
      placeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      externalKey: 'manual:phuket:other',
      googlePlaceId: 'ChIJ-real',
      destinationId: 'dest-phuket',
      cityId: 'city-phuket',
      normalizedName: 'other cafe',
    },
    {
      placeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      externalKey: 'manual:phuket:cafe-phuket-viewpoint',
      googlePlaceId: null,
      destinationId: 'dest-phuket',
      cityId: 'city-phuket',
      normalizedName: 'cafe phuket viewpoint',
    },
    {
      placeId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      externalKey: null,
      googlePlaceId: null,
      destinationId: 'dest-phuket',
      cityId: 'city-other',
      normalizedName: 'cafe phuket viewpoint',
    },
  ];
  const byGoogle = findExistingDiningVenue({
    googlePlaceId: 'ChIJ-real',
    externalKey: 'manual:phuket:new',
    destinationId: 'dest-phuket',
    cityId: 'city-phuket',
    nameEn: 'Brand new name',
  }, existing);
  assert.equal(byGoogle?.placeId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

  const byName = findExistingDiningVenue({
    googlePlaceId: null,
    externalKey: 'manual:phuket:fresh-key',
    destinationId: 'dest-phuket',
    cityId: 'city-phuket',
    nameEn: 'Café Phuket Viewpoint',
  }, existing);
  assert.equal(byName?.placeId, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

  const otherCity = findExistingDiningVenue({
    googlePlaceId: null,
    externalKey: 'manual:phuket:fresh-key',
    destinationId: 'dest-phuket',
    cityId: 'city-phuket-missing',
    nameEn: 'Café Phuket Viewpoint',
  }, existing);
  assert.equal(otherCity, null);
});

test('a dining seed rejects a partial price', () => {
  const parsed = diningSeedSchema.safeParse({
    formatVersion: 'helm.dining.seed.v1',
    venues: [{
      externalKey: 'manual:phuket:example',
      destinationSlug: 'phuket',
      countryCode: 'TH',
      citySlug: 'phuket',
      category: 'cafe',
      slug: 'example',
      nameEn: 'Example',
      nameAr: 'مثال',
      priceMinMinor: 100,
      priceMaxMinor: null,
      priceCurrency: null,
    }],
  });
  assert.equal(parsed.success, false);
});
