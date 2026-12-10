import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mapBangkokAreaSlug,
  mapActivityCuration,
  mapDiningCuration,
  mapNightlifeCuration,
  mapPublicationStatus,
  thbToMinor,
  transformBangkokCuratedSeed,
} from '../src/modules/catalog/domain/bangkok-curated-seed.transform.ts';
import { diningSeedSchema } from '../src/modules/catalog/domain/dining-seed.ts';
import { activitySeedSchema } from '../src/modules/catalog/domain/activity-seed.ts';
import { nightlifeSeedSchema } from '../src/modules/catalog/domain/nightlife-seed.ts';
import {
  canTransition,
  isCreatableStatus,
  isPubliclyVisible,
  seedPublicationToLifecycle,
} from '../src/modules/catalog/domain/lifecycle.ts';

test('thbToMinor converts major THB to satang', () => {
  assert.equal(thbToMinor(500), 50000);
  assert.equal(thbToMinor(null), null);
});

test('mapBangkokAreaSlug maps neighborhoods onto traveler areas', () => {
  assert.equal(mapBangkokAreaSlug('Phra Nakhon'), 'rattanakosin');
  assert.equal(mapBangkokAreaSlug('Silom'), 'silom');
  assert.equal(mapBangkokAreaSlug('Sukhumvit 11'), 'sukhumvit');
  assert.equal(mapBangkokAreaSlug('Riverside'), 'riverside');
  assert.equal(mapBangkokAreaSlug('Ayutthaya'), null);
});

test('category mappers cover seed labels', () => {
  assert.deepEqual(mapDiningCuration(['must_visit', 'instagrammable_best_views']), [
    'must_visit',
    'instagrammable_best_views',
  ]);
  assert.deepEqual(mapActivityCuration(['curated_experience', 'instagrammable_best_views']), [
    'must_do_experience',
    'instagrammable_scenic',
  ]);
  assert.ok(mapNightlifeCuration(['curated_experience'], 'rooftop', null).includes('rooftop_bars'));
  assert.ok(
    mapNightlifeCuration(['curated_experience'], 'nightlife', 'Techno;House').includes(
      'techno_underground',
    ),
  );
});

test('publication status maps to seed + lifecycle', () => {
  assert.equal(mapPublicationStatus('pending_review'), 'pending_review');
  assert.equal(mapPublicationStatus('hold_quality_review'), 'quality_hold');
  assert.equal(seedPublicationToLifecycle('pending_review'), 'pending_verification');
  assert.equal(seedPublicationToLifecycle('hold_quality_review'), 'quality_hold');
  assert.equal(seedPublicationToLifecycle('quality_hold'), 'quality_hold');
});

test('quality_hold lifecycle transitions and visibility', () => {
  assert.equal(canTransition('draft', 'quality_hold'), true);
  assert.equal(canTransition('pending_verification', 'quality_hold'), true);
  assert.equal(canTransition('quality_hold', 'pending_verification'), true);
  assert.equal(canTransition('quality_hold', 'published'), false);
  assert.equal(isPubliclyVisible('quality_hold'), false);
  assert.equal(isCreatableStatus('quality_hold'), true);
});

test('transform produces valid typed seeds for a mixed sample', () => {
  const raw = {
    schema_version: 'helm.bangkok.seed.v1',
    research_date: '2026-12-10',
    publication_policy: 'review required',
    records: [
      {
        seed_id: 'bkk-grand-palace-and-wat-phra-kaew',
        name: 'Grand Palace and Wat Phra Kaew',
        city: 'Bangkok',
        country: 'Thailand',
        area: 'Phra Nakhon',
        venue_type: 'activity',
        categories: ['must_visit'],
        description: 'Royal architecture',
        currency: 'THB',
        price_min: 500,
        price_max: 500,
        estimated_standard_cost: 500,
        price_basis: 'adult admission',
        price_verification_status: 'official_admission',
        duration_minutes: 120,
        recommended_dishes: [],
        music_style: null,
        best_visit_time: null,
        google_maps_url: 'https://www.google.com/maps/search/?api=1&query=Grand%20Palace',
        maps_url_status: 'generated_search_not_place_verified',
        official_website_url: 'https://www.royalgrandpalace.th/en/visit/practical-information',
        source_urls: ['https://www.royalgrandpalace.th/en/visit/practical-information'],
        rating: 4.4,
        review_count: 16200,
        rating_source: 'listing',
        halal_status: null,
        opening_hours: null,
        latitude: null,
        longitude: null,
        google_place_id: null,
        menu_url: null,
        booking_urls: [],
        publication_status: 'pending_review',
        research_date: '2026-12-10',
        last_verified_at: null,
        review_gate: 'rating_screen_passed',
        source_note: null,
      },
      {
        seed_id: 'bkk-after-you-test-cafe',
        name: 'Test Cafe',
        city: 'Bangkok',
        country: 'Thailand',
        area: 'Asok',
        venue_type: 'cafe',
        categories: ['must_visit'],
        description: 'Dessert cafe',
        currency: 'THB',
        price_min: 200,
        price_max: 400,
        estimated_standard_cost: 300,
        price_basis: 'estimated spend',
        price_verification_status: 'estimate',
        duration_minutes: 60,
        recommended_dishes: [{ name: 'Kakigori', price: null }],
        music_style: null,
        best_visit_time: null,
        google_maps_url: 'https://www.google.com/maps/search/?api=1&query=Test%20Cafe',
        maps_url_status: 'generated_search_not_place_verified',
        official_website_url: null,
        source_urls: ['https://example.com/source'],
        rating: null,
        review_count: null,
        rating_source: null,
        halal_status: 'unverified',
        opening_hours: null,
        latitude: null,
        longitude: null,
        google_place_id: null,
        menu_url: null,
        booking_urls: [],
        publication_status: 'hold_quality_review',
        research_date: '2026-12-10',
        last_verified_at: null,
        review_gate: 'below_threshold',
        source_note: null,
      },
      {
        seed_id: 'bkk-above-eleven',
        name: 'Above Eleven',
        city: 'Bangkok',
        country: 'Thailand',
        area: 'Sukhumvit 11',
        venue_type: 'rooftop',
        categories: ['instagrammable_best_views'],
        description: 'Nikkei skyline',
        currency: 'THB',
        price_min: 500,
        price_max: 1800,
        estimated_standard_cost: 1150,
        price_basis: 'estimated spend',
        price_verification_status: 'estimate',
        duration_minutes: 90,
        recommended_dishes: [{ name: 'Ceviche', price: null }],
        music_style: null,
        best_visit_time: 'sunset',
        google_maps_url: 'https://www.google.com/maps/search/?api=1&query=Above%20Eleven',
        maps_url_status: 'generated_search_not_place_verified',
        official_website_url: 'https://example.com/above-eleven',
        source_urls: [],
        rating: 4.5,
        review_count: 3000,
        rating_source: 'listing',
        halal_status: null,
        opening_hours: null,
        latitude: null,
        longitude: null,
        google_place_id: null,
        menu_url: null,
        booking_urls: [],
        publication_status: 'pending_review',
        research_date: '2026-12-10',
        last_verified_at: null,
        review_gate: 'rating_screen_passed',
        source_note: null,
      },
    ],
  };

  const out = transformBangkokCuratedSeed(raw);
  assert.equal(out.report.processed, 3);
  assert.equal(out.report.rejected.length, 0);
  assert.equal(out.report.qualityHold, 1);
  assert.equal(out.report.missingCoordinates, 3);

  const dining = diningSeedSchema.parse(out.dining);
  const activities = activitySeedSchema.parse(out.activities);
  const nightlife = nightlifeSeedSchema.parse(out.nightlife);

  assert.equal(dining.venues.length, 1);
  assert.equal(dining.venues[0]!.publicationStatus, 'quality_hold');
  assert.equal(dining.venues[0]!.priceMinMinor, 20000);
  assert.equal(activities.activities.length, 1);
  assert.equal(activities.activities[0]!.externalKey, 'seed:bkk-grand-palace-and-wat-phra-kaew');
  assert.equal(activities.activities[0]!.areaSlug, 'rattanakosin');
  assert.equal(nightlife.venues.length, 1);
  assert.equal(nightlife.venues[0]!.venueType, 'rooftop_bar');
  assert.ok(nightlife.venues[0]!.curationCategories?.includes('rooftop_bars'));
});
