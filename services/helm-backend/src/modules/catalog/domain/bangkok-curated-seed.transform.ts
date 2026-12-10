/**
 * Transform helm_bangkok_seed research JSON into helm.*.seed.v1 files.
 * Never invents pins, hours, ratings, prices, or dishes.
 */

import { z } from 'zod';

const recommendedDishSchema = z.object({
  name: z.string().min(1),
  price: z.number().nonnegative().nullable().optional(),
});

export const bangkokCuratedRecordSchema = z.object({
  seed_id: z.string().min(1),
  name: z.string().min(1),
  city: z.string().min(1),
  country: z.string().min(1),
  area: z.string().nullable().optional(),
  venue_type: z.enum(['activity', 'restaurant', 'cafe', 'nightlife', 'rooftop']),
  categories: z.array(z.string()).default([]),
  description: z.string().nullable().optional(),
  currency: z.string().length(3).default('THB'),
  price_min: z.number().nonnegative().nullable().optional(),
  price_max: z.number().nonnegative().nullable().optional(),
  estimated_standard_cost: z.number().nonnegative().nullable().optional(),
  price_basis: z.string().nullable().optional(),
  price_verification_status: z.string().nullable().optional(),
  duration_minutes: z.number().int().positive().nullable().optional(),
  recommended_dishes: z.array(recommendedDishSchema).default([]),
  music_style: z.string().nullable().optional(),
  best_visit_time: z.string().nullable().optional(),
  google_maps_url: z.string().nullable().optional(),
  maps_url_status: z.string().nullable().optional(),
  official_website_url: z.string().nullable().optional(),
  source_urls: z.array(z.string()).default([]),
  rating: z.number().nullable().optional(),
  review_count: z.number().int().nonnegative().nullable().optional(),
  rating_source: z.string().nullable().optional(),
  rating_note: z.string().nullable().optional(),
  halal_status: z.string().nullable().optional(),
  opening_hours: z.unknown().nullable().optional(),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  google_place_id: z.string().nullable().optional(),
  menu_url: z.string().nullable().optional(),
  booking_urls: z.array(z.string()).default([]),
  publication_status: z.string().nullable().optional(),
  research_date: z.string().nullable().optional(),
  last_verified_at: z.string().nullable().optional(),
  review_gate: z.string().nullable().optional(),
  source_note: z.string().nullable().optional(),
});

export const bangkokCuratedSeedSchema = z.object({
  schema_version: z.string().optional(),
  destination: z.string().optional(),
  research_date: z.string().optional(),
  publication_policy: z.string().optional(),
  records: z.array(bangkokCuratedRecordSchema).min(1),
});

export type BangkokCuratedRecord = z.infer<typeof bangkokCuratedRecordSchema>;
export type BangkokCuratedSeed = z.infer<typeof bangkokCuratedSeedSchema>;

/** THB major units → minor (satang). */
export function thbToMinor(amount: number | null | undefined): number | null {
  if (amount == null || !Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

export function slugFromSeedId(seedId: string): string {
  return seedId.replace(/^bkk-/, '');
}

/** Map research area labels onto traveler Bangkok planning areas (or null for out-of-city). */
export function mapBangkokAreaSlug(area: string | null | undefined): string | null {
  if (!area) return null;
  const key = area.trim().toLowerCase();
  const outOfCity = new Set(['ayutthaya', 'samut songkhram']);
  if (outOfCity.has(key)) return null;

  const rattanakosin = new Set([
    'phra nakhon',
    'old town',
    'pom prap',
    'chinatown',
    'talat noi',
  ]);
  if (rattanakosin.has(key)) return 'rattanakosin';

  const riverside = new Set([
    'riverside',
    'khlong san',
    'thon buri',
    'bangkok yai',
  ]);
  if (riverside.has(key)) return 'riverside';

  const silom = new Set([
    'silom',
    'sathorn',
    'bang rak',
    'sam yan',
    'lumphini',
    'wireless road',
  ]);
  if (silom.has(key)) return 'silom';

  // Default metro / east-bank neighborhoods onto Sukhumvit planning centroid.
  return 'sukhumvit';
}

export function mapDiningCuration(
  categories: string[],
): Array<
  | 'must_visit'
  | 'instagrammable_best_views'
  | 'hidden_gem'
  | 'local_favorites'
  | 'best_value'
  | 'luxury_experience'
> {
  const out = new Set<
    | 'must_visit'
    | 'instagrammable_best_views'
    | 'hidden_gem'
    | 'local_favorites'
    | 'best_value'
    | 'luxury_experience'
  >();
  for (const raw of categories) {
    if (raw === 'must_visit') out.add('must_visit');
    if (raw === 'instagrammable_best_views') out.add('instagrammable_best_views');
    if (raw === 'hidden_gem' || raw === 'hidden_gems') out.add('hidden_gem');
    if (raw === 'local_favorites') out.add('local_favorites');
    if (raw === 'best_value') out.add('best_value');
    if (raw === 'luxury' || raw === 'luxury_experience' || raw === 'luxury_experiences') {
      out.add('luxury_experience');
    }
  }
  return [...out].slice(0, 4);
}

export function mapActivityCuration(
  categories: string[],
): Array<
  | 'must_visit'
  | 'must_do_experience'
  | 'instagrammable_scenic'
  | 'hidden_gem'
  | 'local_favorites'
  | 'best_value'
  | 'luxury_experience'
> {
  const out = new Set<
    | 'must_visit'
    | 'must_do_experience'
    | 'instagrammable_scenic'
    | 'hidden_gem'
    | 'local_favorites'
    | 'best_value'
    | 'luxury_experience'
  >();
  for (const raw of categories) {
    if (raw === 'must_visit') out.add('must_visit');
    if (raw === 'curated_experience' || raw === 'must_do_experience') out.add('must_do_experience');
    if (raw === 'instagrammable_best_views' || raw === 'instagrammable_scenic') {
      out.add('instagrammable_scenic');
    }
    if (raw === 'hidden_gem' || raw === 'hidden_gems') out.add('hidden_gem');
    if (raw === 'local_favorites') out.add('local_favorites');
    if (raw === 'best_value') out.add('best_value');
    if (raw === 'luxury' || raw === 'luxury_experience' || raw === 'luxury_experiences') {
      out.add('luxury_experience');
    }
  }
  return [...out].slice(0, 4);
}

export function mapNightlifeCuration(
  categories: string[],
  venueType: 'nightlife' | 'rooftop',
  musicStyle: string | null | undefined,
): string[] {
  const out = new Set<string>();
  if (venueType === 'rooftop') out.add('rooftop_bars');
  else out.add('nightclubs');

  for (const raw of categories) {
    if (raw === 'must_visit') out.add('must_visit');
    if (raw === 'curated_experience') out.add('signature_experience');
    if (raw === 'instagrammable_best_views') out.add('rooftop_bars');
  }

  const music = (musicStyle ?? '').toLowerCase();
  if (music.includes('techno') || music.includes('underground') || music.includes('psytrance')) {
    out.add('techno_underground');
  }
  if (music.includes('house') || music.includes('minimal') || music.includes('deep tech')) {
    out.add('house_electronic');
  }
  if (music.includes('hip hop') || music.includes('hip-hop') || music.includes('r&b') || music.includes('rnb')) {
    out.add('hip_hop_rnb');
  }
  if (music.includes('live')) out.add('live_music');

  return [...out].slice(0, 12);
}

export function mapPublicationStatus(
  status: string | null | undefined,
): 'draft' | 'pending_review' | 'hold_quality_review' | 'quality_hold' {
  if (status === 'hold_quality_review' || status === 'quality_hold') return 'quality_hold';
  if (status === 'pending_review' || status === 'pending_verification') return 'pending_review';
  if (status === 'draft') return 'draft';
  return 'pending_review';
}

function mapHalal(
  status: string | null | undefined,
): 'unverified' | 'halal' | 'not_halal' | null {
  if (status == null) return null;
  const s = status.toLowerCase();
  if (s === 'halal' || s === 'halal_certified') return 'halal';
  if (s === 'not_halal') return 'not_halal';
  return 'unverified';
}

function mapPriceVerification(
  status: string | null | undefined,
): 'editorial_estimate' | 'unverified' | 'verified' | null {
  if (!status) return null;
  if (status === 'official_admission' || status === 'verified') return 'verified';
  if (status === 'estimate') return 'editorial_estimate';
  return 'unverified';
}

function isHttpUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function buildSources(record: BangkokCuratedRecord) {
  const collectedAt = record.research_date ?? record.last_verified_at ?? '2026-12-10';
  const sources: Array<{
    sourceType: 'official_website' | 'maps_listing' | 'manual_research' | 'other';
    name: string;
    url: string | null;
    notes: string | null;
    collectedAt: string;
    verificationStatus: 'unverified' | 'verified';
  }> = [];

  if (isHttpUrl(record.official_website_url)) {
    sources.push({
      sourceType: 'official_website',
      name: `${record.name} official site`,
      url: record.official_website_url,
      notes: null,
      collectedAt,
      verificationStatus: 'unverified',
    });
  }

  if (isHttpUrl(record.google_maps_url)) {
    sources.push({
      sourceType: 'maps_listing',
      name: 'Google Maps search URL',
      url: record.google_maps_url,
      notes: `maps_url_status=${record.maps_url_status ?? 'unknown'}`,
      collectedAt,
      verificationStatus: 'unverified',
    });
  }

  for (const url of record.source_urls ?? []) {
    if (!isHttpUrl(url)) continue;
    if (sources.some((s) => s.url === url)) continue;
    sources.push({
      sourceType: 'manual_research',
      name: 'Research source',
      url,
      notes: record.source_note ?? null,
      collectedAt,
      verificationStatus: 'unverified',
    });
  }

  if (sources.length === 0) {
    sources.push({
      sourceType: 'manual_research',
      name: 'Bangkok curated seed research',
      url: null,
      notes: record.source_note ?? 'Imported from helm_bangkok_seed; requires staff verification',
      collectedAt,
      verificationStatus: 'unverified',
    });
  }

  return sources.slice(0, 20);
}

function buildRating(record: BangkokCuratedRecord) {
  if (record.rating == null) return null;
  return {
    value: record.rating,
    scale: 5,
    reviewCount: record.review_count ?? null,
    platform: record.rating_source ?? 'unspecified',
    observedAt: record.research_date ?? '2026-12-10',
  };
}

function activityKind(record: BangkokCuratedRecord): string {
  const min = record.price_min;
  if (min === 0) return 'free_attraction';
  const name = record.name.toLowerCase();
  if (name.includes('cruise') || name.includes('class') || name.includes('tour')) {
    return 'guided_tour';
  }
  if (name.includes('day trip') || record.area?.toLowerCase() === 'ayutthaya') return 'day_trip';
  return 'paid_attraction';
}

function nightlifeVenueType(record: BangkokCuratedRecord): string {
  if (record.venue_type === 'rooftop') return 'rooftop_bar';
  const music = (record.music_style ?? '').toLowerCase();
  if (music.includes('techno') && music.includes('underground')) return 'techno_underground';
  return 'nightclub';
}

function musicGenres(musicStyle: string | null | undefined): string[] {
  if (!musicStyle) return [];
  return musicStyle
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, 30);
}

export type TransformReport = {
  processed: number;
  rejected: Array<{ seedId: string; reason: string }>;
  diningCount: number;
  activityCount: number;
  nightlifeCount: number;
  qualityHold: number;
  pendingReview: number;
  missingRating: number;
  missingPrice: number;
  missingUrl: number;
  missingCoordinates: number;
  missingHours: number;
  byCategory: Record<string, number>;
  byVenueType: Record<string, number>;
  qualityScreenPassed: number;
  requiringVerification: number;
};

export type TransformOutput = {
  dining: {
    formatVersion: 'helm.dining.seed.v1';
    sourceLabel: string;
    venues: unknown[];
  };
  activities: {
    formatVersion: 'helm.activity.seed.v1';
    sourceLabel: string;
    activities: unknown[];
  };
  nightlife: {
    formatVersion: 'helm.nightlife.seed.v1';
    sourceLabel: string;
    venues: unknown[];
  };
  report: TransformReport;
};

export function transformBangkokCuratedSeed(raw: unknown): TransformOutput {
  const parsed = bangkokCuratedSeedSchema.parse(raw);
  const diningVenues: unknown[] = [];
  const activities: unknown[] = [];
  const nightlifeVenues: unknown[] = [];
  const rejected: TransformReport['rejected'] = [];
  const byCategory: Record<string, number> = {};
  const byVenueType: Record<string, number> = {};
  let qualityHold = 0;
  let pendingReview = 0;
  let missingRating = 0;
  let missingPrice = 0;
  let missingUrl = 0;
  let missingCoordinates = 0;
  let missingHours = 0;
  let qualityScreenPassed = 0;
  let requiringVerification = 0;

  const sourceLabel =
    `Bangkok curated research seed (${parsed.research_date ?? '2026-12-10'}); `
    + 'pending staff verification; estimates not supplier quotes';

  for (const record of parsed.records) {
    byVenueType[record.venue_type] = (byVenueType[record.venue_type] ?? 0) + 1;
    for (const cat of record.categories) {
      byCategory[cat] = (byCategory[cat] ?? 0) + 1;
    }

    if (record.rating == null) missingRating += 1;
    if (record.price_min == null && record.estimated_standard_cost == null) missingPrice += 1;
    if (!record.official_website_url && !(record.source_urls?.length)) missingUrl += 1;
    if (record.latitude == null || record.longitude == null) missingCoordinates += 1;
    if (record.opening_hours == null) missingHours += 1;
    if (record.review_gate === 'rating_screen_passed') qualityScreenPassed += 1;
    else requiringVerification += 1;

    const publicationStatus = mapPublicationStatus(record.publication_status);
    if (publicationStatus === 'quality_hold' || publicationStatus === 'hold_quality_review') {
      qualityHold += 1;
    } else {
      pendingReview += 1;
    }

    const externalKey = `seed:${record.seed_id}`;
    const slug = slugFromSeedId(record.seed_id);
    const areaSlug = mapBangkokAreaSlug(record.area);
    const priceMinMinor = thbToMinor(record.price_min);
    const priceMaxMinor = thbToMinor(record.price_max ?? record.price_min);
    const standardMinor = thbToMinor(record.estimated_standard_cost);
    const sources = buildSources(record);
    const rating = buildRating(record);
    const collectedNote =
      `review_gate=${record.review_gate ?? 'n/a'}; `
      + `price_basis=${record.price_basis ?? 'n/a'}; `
      + `price_verification=${record.price_verification_status ?? 'n/a'}`;

    try {
      if (record.venue_type === 'restaurant' || record.venue_type === 'cafe') {
        const dishes = (record.recommended_dishes ?? []).map((d) => ({
          name: d.name,
          kind: 'dish' as const,
          priceMinMinor: thbToMinor(d.price ?? null),
          priceMaxMinor: thbToMinor(d.price ?? null),
          currency: d.price != null ? 'THB' : null,
          verificationStatus: 'editorial_estimate' as const,
          recommended: true,
        }));
        diningVenues.push({
          externalKey,
          googlePlaceId: record.google_place_id,
          destinationSlug: 'bangkok',
          countryCode: 'TH',
          citySlug: 'bangkok',
          areaSlug,
          category: record.venue_type === 'cafe' ? 'cafe' : 'restaurant',
          venueKind: record.venue_type === 'cafe' ? 'cafe' : 'restaurant',
          curationCategories: mapDiningCuration(record.categories),
          slug,
          nameEn: record.name,
          nameAr: record.name,
          shortDescriptionEn: record.description ?? null,
          shortDescriptionAr: record.description ?? null,
          descriptionEn: record.description
            ? `${record.description}. ${collectedNote}`
            : collectedNote,
          descriptionAr: record.description ?? null,
          latitude: record.latitude,
          longitude: record.longitude,
          addressText: record.area ? `${record.area}, Bangkok, Thailand` : null,
          websiteUrl: isHttpUrl(record.official_website_url) ? record.official_website_url : null,
          googleMapsUrl: isHttpUrl(record.google_maps_url) ? record.google_maps_url : null,
          priceMinMinor,
          priceMaxMinor,
          priceCurrency: priceMinMinor != null ? 'THB' : null,
          cuisineTypes: [],
          mealTypes: [],
          dietaryOptions: [],
          openingHours: null,
          recommendedVisitWindows: record.best_visit_time
            ? { daily: null }
            : null,
          tags: record.venue_type === 'cafe' ? ['coffee'] : ['local_food'],
          isFeatured: record.categories.includes('must_visit'),
          publicationStatus,
          lightMealMinor: priceMinMinor,
          standardMealMinor: standardMinor ?? priceMinMinor,
          premiumMealMinor: priceMaxMinor,
          mealCurrency: priceMinMinor != null ? 'THB' : null,
          priceVerificationStatus: mapPriceVerification(record.price_verification_status),
          urlVerificationStatus: 'unverified',
          bestVisitTime: record.best_visit_time ?? null,
          menuUrl: isHttpUrl(record.menu_url) ? record.menu_url : null,
          halalStatus: mapHalal(record.halal_status),
          recommendedOrder: dishes.map((d) => d.name),
          dishes,
          rating,
          sources,
        });
      } else if (record.venue_type === 'activity') {
        const free = record.price_min === 0;
        activities.push({
          externalKey,
          googlePlaceId: record.google_place_id,
          destinationSlug: 'bangkok',
          countryCode: 'TH',
          citySlug: 'bangkok',
          areaSlug,
          placeCategory: 'attraction',
          placeSlug: slug,
          experienceSlug: slug,
          activityKind: activityKind(record),
          curationCategories: mapActivityCuration(record.categories),
          nameEn: record.name,
          nameAr: record.name,
          shortDescriptionEn: record.description ?? null,
          shortDescriptionAr: record.description ?? null,
          descriptionEn: record.description
            ? `${record.description}. ${collectedNote}`
            : collectedNote,
          descriptionAr: record.description ?? null,
          latitude: record.latitude,
          longitude: record.longitude,
          addressText: record.area ? `${record.area}, Bangkok, Thailand` : null,
          officialWebsiteUrl: isHttpUrl(record.official_website_url) ? record.official_website_url : null,
          bookingUrl: isHttpUrl(record.booking_urls?.[0]) ? record.booking_urls![0] : null,
          openingHours: null,
          durationMinutes: record.duration_minutes ?? null,
          weatherDependent: null,
          physicalIntensity: null,
          transportRequirement: 'self_arranged',
          estimatedPriceMinMinor: free ? null : priceMinMinor,
          estimatedPriceMaxMinor: free ? null : priceMaxMinor,
          estimatedPriceCurrency: free || priceMinMinor == null ? null : 'THB',
          editorialNotes: collectedNote,
          tags: ['cultural'],
          isFeatured: record.categories.includes('must_visit'),
          publicationStatus,
          rating,
          sources,
          offers: [],
        });
      } else if (record.venue_type === 'nightlife' || record.venue_type === 'rooftop') {
        const genres = musicGenres(record.music_style);
        const curation = mapNightlifeCuration(
          record.categories,
          record.venue_type,
          record.music_style,
        );
        nightlifeVenues.push({
          externalKey,
          googlePlaceId: record.google_place_id,
          destinationSlug: 'bangkok',
          countryCode: 'TH',
          citySlug: 'bangkok',
          areaSlug,
          venueType: nightlifeVenueType(record),
          curationCategories: curation,
          secondaryCategories: genres,
          slug,
          nameEn: record.name,
          nameAr: null,
          shortDescriptionEn: record.description ?? null,
          descriptionEn: record.description
            ? `${record.description}. ${collectedNote}`
            : collectedNote,
          whatMakesItSpecialEn: record.description ?? null,
          latitude: record.latitude,
          longitude: record.longitude,
          addressText: record.area ? `${record.area}, Bangkok, Thailand` : null,
          websiteUrl: isHttpUrl(record.official_website_url) ? record.official_website_url : null,
          googleMapsUrl: isHttpUrl(record.google_maps_url) ? record.google_maps_url : null,
          bookingUrl: isHttpUrl(record.booking_urls?.[0]) ? record.booking_urls![0] : null,
          musicGenres: genres,
          atmosphereTags: record.venue_type === 'rooftop' ? ['rooftop'] : ['nightlife'],
          priceCategory: 'moderate',
          helmPriority: record.categories.includes('must_visit') ? 'must_visit' : 'highly_recommended',
          isSignatureExperience: record.categories.includes('curated_experience'),
          isFeatured: record.categories.includes('must_visit'),
          publicationStatus,
          openingHours: null,
          recommendedDurationMinutes: record.duration_minutes ?? null,
          sunsetView: record.best_visit_time === 'sunset' || record.venue_type === 'rooftop',
          instagrammable: record.categories.includes('instagrammable_best_views'),
          weatherDependent: record.venue_type === 'rooftop' ? true : null,
          averageSpendMinMinor: priceMinMinor,
          averageSpendMaxMinor: priceMaxMinor,
          priceCurrency: priceMinMinor != null ? 'THB' : null,
          priceIsEstimated: record.price_verification_status !== 'official_admission',
          tags: record.venue_type === 'rooftop'
            ? ['rooftop', 'nightlife']
            : ['nightlife'],
          sources,
        });
      } else {
        rejected.push({ seedId: record.seed_id, reason: `unsupported venue_type` });
      }
    } catch (err) {
      rejected.push({
        seedId: record.seed_id,
        reason: err instanceof Error ? err.message : 'transform_failed',
      });
    }
  }

  return {
    dining: {
      formatVersion: 'helm.dining.seed.v1',
      sourceLabel,
      venues: diningVenues,
    },
    activities: {
      formatVersion: 'helm.activity.seed.v1',
      sourceLabel,
      activities,
    },
    nightlife: {
      formatVersion: 'helm.nightlife.seed.v1',
      sourceLabel,
      venues: nightlifeVenues,
    },
    report: {
      processed: parsed.records.length,
      rejected,
      diningCount: diningVenues.length,
      activityCount: activities.length,
      nightlifeCount: nightlifeVenues.length,
      qualityHold,
      pendingReview,
      missingRating,
      missingPrice,
      missingUrl,
      missingCoordinates,
      missingHours,
      byCategory,
      byVenueType,
      qualityScreenPassed,
      requiringVerification,
    },
  };
}
