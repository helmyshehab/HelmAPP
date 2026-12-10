import { z } from 'zod';

/**
 * Dining seed "pending_review" is the catalog status pending_verification.
 * Publication bar (pin, representable hours, source URL; ratings only when sourced):
 * see dining-publish-bar.ts — enforced on restaurant/cafe publish transitions.
 */
export const DINING_SEED_STATUSES = [
  'draft',
  'pending_review',
  'hold_quality_review',
  'quality_hold',
  'published',
  'archived',
] as const;

export const DINING_CURATION_CATEGORIES = [
  'must_visit',
  'instagrammable_best_views',
  'hidden_gem',
  'local_favorites',
  'best_value',
  'luxury_experience',
] as const;

export const DINING_VENUE_KINDS = ['restaurant', 'cafe', 'hybrid'] as const;

export const DINING_TAGS = [
  'ocean_view',
  'sunset',
  'beachfront',
  'jungle',
  'romantic',
  'fine_dining',
  'breakfast',
  'brunch',
  'local_food',
  'heritage',
  'street_food',
  'photography',
  'seafood',
  'coffee',
  'groups',
  'city_view',
] as const;

const DINING_ITEM_STATUSES = [
  'suggested_unverified',
  'previously_reported_unverified',
  'editorial_estimate',
  'unverified',
  'verified',
] as const;

const nullableUrl = z.string().url().nullable();

export const diningSeedSchema = z.object({
  formatVersion: z.literal('helm.dining.seed.v1'),
  sourceLabel: z.string().min(1).max(200).optional(),
  venues: z.array(z.object({
    externalKey: z.string().min(1).max(200),
    googlePlaceId: z.string().min(1).max(200).nullable().optional(),
    destinationSlug: z.string().min(1).max(120),
    countryCode: z.string().length(2),
    citySlug: z.string().min(1).max(120),
    areaSlug: z.string().min(1).max(120).nullable().optional(),
    category: z.enum(['restaurant', 'cafe']),
    venueKind: z.enum(DINING_VENUE_KINDS).nullable().optional(),
    curationCategories: z.array(z.enum(DINING_CURATION_CATEGORIES)).max(4).optional(),
    slug: z.string().min(1).max(120),
    nameEn: z.string().min(1).max(200),
    nameAr: z.string().min(1).max(200),
    shortDescriptionEn: z.string().max(500).nullable().optional(),
    shortDescriptionAr: z.string().max(500).nullable().optional(),
    descriptionEn: z.string().max(10000).nullable().optional(),
    descriptionAr: z.string().max(10000).nullable().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    addressText: z.string().max(500).nullable().optional(),
    contactPhone: z.string().max(40).nullable().optional(),
    websiteUrl: nullableUrl.optional(),
    instagramUrl: nullableUrl.optional(),
    googleMapsUrl: nullableUrl.optional(),
    priceLevel: z.number().int().min(1).max(4).nullable().optional(),
    priceMinMinor: z.number().int().nonnegative().nullable().optional(),
    priceMaxMinor: z.number().int().nonnegative().nullable().optional(),
    priceCurrency: z.string().length(3).nullable().optional(),
    cuisineTypes: z.array(z.string().min(1).max(40)).max(40).optional(),
    mealTypes: z.array(z.string().min(1).max(40)).max(20).optional(),
    dietaryOptions: z.array(z.string().min(1).max(40)).max(40).optional(),
    openingHours: z
      .object({
        daily: z.object({ start: z.string(), end: z.string() }).nullable().optional(),
        weekly: z
          .object({
            sun: z.union([z.object({ closed: z.literal(true) }), z.object({ windows: z.array(z.object({ start: z.string(), end: z.string() })) })]).optional(),
            mon: z.union([z.object({ closed: z.literal(true) }), z.object({ windows: z.array(z.object({ start: z.string(), end: z.string() })) })]).optional(),
            tue: z.union([z.object({ closed: z.literal(true) }), z.object({ windows: z.array(z.object({ start: z.string(), end: z.string() })) })]).optional(),
            wed: z.union([z.object({ closed: z.literal(true) }), z.object({ windows: z.array(z.object({ start: z.string(), end: z.string() })) })]).optional(),
            thu: z.union([z.object({ closed: z.literal(true) }), z.object({ windows: z.array(z.object({ start: z.string(), end: z.string() })) })]).optional(),
            fri: z.union([z.object({ closed: z.literal(true) }), z.object({ windows: z.array(z.object({ start: z.string(), end: z.string() })) })]).optional(),
            sat: z.union([z.object({ closed: z.literal(true) }), z.object({ windows: z.array(z.object({ start: z.string(), end: z.string() })) })]).optional(),
          })
          .optional(),
      })
      .nullable()
      .optional(),
    recommendedVisitWindows: z.object({
      daily: z.object({ start: z.string(), end: z.string() }).nullable(),
    }).nullable().optional(),
    tags: z.array(z.enum(DINING_TAGS)).max(DINING_TAGS.length).optional(),
    isFeatured: z.boolean().optional(),
    publicationStatus: z.enum(DINING_SEED_STATUSES).optional(),
    lightMealMinor: z.number().int().nonnegative().nullable().optional(),
    standardMealMinor: z.number().int().nonnegative().nullable().optional(),
    premiumMealMinor: z.number().int().nonnegative().nullable().optional(),
    mealCurrency: z.string().length(3).nullable().optional(),
    priceVerificationStatus: z.enum([
      'editorial_estimate',
      'previously_reported_unverified',
      'unverified',
      'verified',
    ]).nullable().optional(),
    urlVerificationStatus: z.enum(['not_rechecked', 'unverified', 'verified']).nullable().optional(),
    bestVisitTime: z.string().max(200).nullable().optional(),
    menuUrl: nullableUrl.optional(),
    halalStatus: z.enum(['unverified', 'halal', 'not_halal']).nullable().optional(),
    reservationRecommended: z.boolean().nullable().optional(),
    serviceChargePercentage: z.number().min(0).max(100).nullable().optional(),
    taxPercentage: z.number().min(0).max(100).nullable().optional(),
    minimumSpendMinor: z.number().int().nonnegative().nullable().optional(),
    recommendedOrder: z.array(z.string().min(1).max(200)).max(20).optional(),
    imageUrls: z.array(z.string().url()).max(20).optional(),
    lastVerifiedAt: z.string().date().nullable().optional(),
    dishes: z.array(z.object({
      name: z.string().min(1).max(200),
      kind: z.enum(['dish', 'drink']).default('dish'),
      priceMinMinor: z.number().int().nonnegative().nullable().optional(),
      priceMaxMinor: z.number().int().nonnegative().nullable().optional(),
      currency: z.string().length(3).nullable().optional(),
      verificationStatus: z.enum(DINING_ITEM_STATUSES).nullable().optional(),
      recommended: z.boolean().optional(),
    })).max(40).optional(),
    rating: z.object({
      value: z.number().min(0).max(10),
      scale: z.number().positive().default(5),
      reviewCount: z.number().int().nonnegative().nullable().optional(),
      platform: z.string().min(1).max(80),
      observedAt: z.string().date(),
    }).nullable().optional(),
    sources: z.array(z.object({
      sourceType: z.enum([
        'official_website',
        'hotel_website',
        'booking_platform',
        'maps_listing',
        'manual_research',
        'direct_confirmation',
        'partner_feed',
        'other',
      ]),
      name: z.string().min(1).max(200),
      url: z.string().url().nullable().optional(),
      notes: z.string().max(1000).nullable().optional(),
      collectedAt: z.string().date().optional(),
      verificationStatus: z.enum(['unverified', 'verified', 'rejected', 'stale']).optional(),
    })).max(20).optional(),
  }).superRefine((venue, ctx) => {
    const hasMin = venue.priceMinMinor != null;
    const hasMax = venue.priceMaxMinor != null;
    const hasCurrency = venue.priceCurrency != null;
    if (hasMin !== hasMax || hasMin !== hasCurrency) {
      ctx.addIssue({
        code: 'custom',
        message: 'priceMinMinor, priceMaxMinor, and priceCurrency must all be set or all be null',
        path: ['priceMinMinor'],
      });
    }
    if (hasMin && hasMax && venue.priceMinMinor! > venue.priceMaxMinor!) {
      ctx.addIssue({
        code: 'custom',
        message: 'priceMinMinor cannot exceed priceMaxMinor',
        path: ['priceMaxMinor'],
      });
    }
    const hasMeal = venue.lightMealMinor != null
      || venue.standardMealMinor != null
      || venue.premiumMealMinor != null;
    if (hasMeal && venue.mealCurrency == null) {
      ctx.addIssue({
        code: 'custom',
        message: 'mealCurrency is required when a meal estimate is set',
        path: ['mealCurrency'],
      });
    }
    for (const [index, dish] of (venue.dishes ?? []).entries()) {
      const dishMin = dish.priceMinMinor != null;
      const dishMax = dish.priceMaxMinor != null;
      if ((dishMin || dishMax) && dish.currency == null) {
        ctx.addIssue({
          code: 'custom',
          message: 'currency is required when a dish price is set',
          path: ['dishes', index, 'currency'],
        });
      }
      if (dishMin && dishMax && dish.priceMinMinor! > dish.priceMaxMinor!) {
        ctx.addIssue({
          code: 'custom',
          message: 'dish priceMinMinor cannot exceed priceMaxMinor',
          path: ['dishes', index, 'priceMaxMinor'],
        });
      }
    }
  })).max(5000),
});

export type DiningSeed = z.infer<typeof diningSeedSchema>;
export type DiningSeedVenue = DiningSeed['venues'][number];

export type DiningMatchRow = {
  placeId: string;
  externalKey: string | null;
  googlePlaceId: string | null;
  destinationId: string;
  cityId: string | null;
  slug: string | null;
  normalizedName: string | null;
};

const ACCENTED = 'áàâäãåéèêëíìîïóòôöõúùûüýÿñç';
const PLAIN = 'aaaaaaeeeeiiiiooooouuuuyync';

/** Same folding as catalog.normalize_venue_name, so "Café Phuket" matches "cafe phuket". */
export function normalizeVenueName(name: string): string | null {
  let folded = name.toLowerCase();
  for (let i = 0; i < ACCENTED.length; i += 1) {
    folded = folded.replaceAll(ACCENTED[i]!, PLAIN[i]!);
  }
  const normalized = folded.replace(/[^a-z0-9]+/g, ' ').trim();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Match an existing venue before insert.
 * Google Place ID wins, then the stable external key, then normalized name in the same city.
 */
export function findExistingDiningVenue(
  venue: {
    googlePlaceId?: string | null;
    externalKey: string;
    destinationId: string;
    cityId: string;
    slug?: string;
    nameEn: string;
  },
  existing: readonly DiningMatchRow[],
): DiningMatchRow | null {
  if (venue.googlePlaceId) {
    const byGoogle = existing.find((row) => row.googlePlaceId === venue.googlePlaceId);
    if (byGoogle) return byGoogle;
  }
  const byKey = existing.find((row) => row.externalKey === venue.externalKey);
  if (byKey) return byKey;
  if (venue.slug) {
    const bySlug = existing.find((row) =>
      row.destinationId === venue.destinationId
      && row.slug === venue.slug,
    );
    if (bySlug) return bySlug;
  }
  const normalized = normalizeVenueName(venue.nameEn);
  if (!normalized) return null;
  return existing.find((row) =>
    row.destinationId === venue.destinationId
    && row.cityId === venue.cityId
    && row.normalizedName === normalized,
  ) ?? null;
}
