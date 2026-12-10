import { z } from 'zod';
import { normalizeVenueName } from './dining-seed';

export const ACTIVITY_KINDS = [
  'free_attraction',
  'paid_attraction',
  'guided_tour',
  'day_trip',
  'nightlife',
  'adventure',
  'beach',
  'shopping',
  'wellness',
  'cultural',
  'luxury',
] as const;

export const ACTIVITY_CURATION_CATEGORIES = [
  'must_visit',
  'must_do_experience',
  'instagrammable_scenic',
  'hidden_gem',
  'local_favorites',
  'best_value',
  'luxury_experience',
] as const;

export const ACTIVITY_SEED_STATUSES = [
  'draft',
  'pending_review',
  'hold_quality_review',
  'quality_hold',
] as const;

export const ACTIVITY_PARTIES = [
  'solo',
  'couple',
  'friends',
  'family',
  'school_group',
  'luxury',
] as const;

export const ACTIVITY_TAGS = [
  'adventure',
  'beach',
  'wellness',
  'cultural',
  'nightlife',
  'shopping',
  'family',
  'luxury',
] as const;

const nullableUrl = z.string().url().nullable();

const confirmedOffer = z.object({
  supplierCode: z.string().min(1).max(80),
  supplierNameEn: z.string().min(1).max(200),
  supplierNameAr: z.string().max(200).nullable().optional(),
  code: z.string().min(1).max(80),
  nameEn: z.string().min(1).max(200),
  nameAr: z.string().max(200).nullable().optional(),
  priceUnit: z.enum(['per_person', 'per_group', 'flat']),
  partyBasis: z.enum(['adult', 'child', 'group', 'unit']),
  amountKind: z.enum(['supplier_provided', 'explicit_free']),
  amount: z.number().nonnegative().nullable(),
  currency: z.string().length(3),
  sourceUrl: z.string().url(),
  effectiveFrom: z.string().date(),
  effectiveUntil: z.string().date().nullable().optional(),
}).superRefine((offer, ctx) => {
  if (offer.amountKind === 'explicit_free' && offer.amount !== 0) {
    ctx.addIssue({ code: 'custom', message: 'explicit_free requires amount 0', path: ['amount'] });
  }
  if (offer.amountKind === 'supplier_provided' && offer.amount == null) {
    ctx.addIssue({ code: 'custom', message: 'supplier_provided requires an amount', path: ['amount'] });
  }
});

export const activitySeedSchema = z.object({
  formatVersion: z.literal('helm.activity.seed.v1'),
  sourceLabel: z.string().min(1).max(200).optional(),
  activities: z.array(z.object({
    externalKey: z.string().min(1).max(200),
    googlePlaceId: z.string().min(1).max(200).nullable().optional(),
    destinationSlug: z.string().min(1).max(120),
    countryCode: z.string().length(2),
    citySlug: z.string().min(1).max(120),
    areaSlug: z.string().min(1).max(120).nullable().optional(),
    placeCategory: z.enum(['activity', 'attraction', 'nightlife']),
    placeSlug: z.string().min(1).max(120),
    experienceSlug: z.string().min(1).max(120),
    activityKind: z.enum(ACTIVITY_KINDS).nullable().optional(),
    curationCategories: z.array(z.enum(ACTIVITY_CURATION_CATEGORIES)).max(4).optional(),
    nameEn: z.string().min(1).max(200),
    nameAr: z.string().min(1).max(200),
    experienceNameEn: z.string().min(1).max(200).optional(),
    experienceNameAr: z.string().min(1).max(200).optional(),
    shortDescriptionEn: z.string().max(500).nullable().optional(),
    shortDescriptionAr: z.string().max(500).nullable().optional(),
    descriptionEn: z.string().max(10000).nullable().optional(),
    descriptionAr: z.string().max(10000).nullable().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    addressText: z.string().max(500).nullable().optional(),
    officialWebsiteUrl: nullableUrl.optional(),
    bookingUrl: nullableUrl.optional(),
    openingHours: z
      .object({
        daily: z.object({ start: z.string(), end: z.string() }).nullable().optional(),
        weekly: z.record(z.string(), z.unknown()).optional(),
      })
      .nullable()
      .optional(),
    durationMinutes: z.number().int().positive().nullable().optional(),
    seasonMonths: z.array(z.number().int().min(1).max(12)).max(12).nullable().optional(),
    weatherDependent: z.boolean().nullable().optional(),
    physicalIntensity: z.enum(['low', 'moderate', 'high']).nullable().optional(),
    minAgeYears: z.number().int().nonnegative().nullable().optional(),
    maxAgeYears: z.number().int().nonnegative().nullable().optional(),
    transportRequirement: z.enum(['none', 'hotel_pickup', 'self_arranged', 'included_transfer']).nullable().optional(),
    inclusions: z.array(z.string().min(1).max(200)).max(40).nullable().optional(),
    exclusions: z.array(z.string().min(1).max(200)).max(40).nullable().optional(),
    estimatedPriceMinMinor: z.number().int().nonnegative().nullable().optional(),
    estimatedPriceMaxMinor: z.number().int().nonnegative().nullable().optional(),
    estimatedPriceCurrency: z.string().length(3).nullable().optional(),
    editorialScore: z.number().min(0).max(100).nullable().optional(),
    editorialNotes: z.string().max(1000).nullable().optional(),
    isClosed: z.boolean().nullable().optional(),
    isUnsafe: z.boolean().nullable().optional(),
    suitableParties: z.array(z.enum(ACTIVITY_PARTIES)).max(ACTIVITY_PARTIES.length).nullable().optional(),
    tags: z.array(z.enum(ACTIVITY_TAGS)).max(ACTIVITY_TAGS.length).optional(),
    isFeatured: z.boolean().optional(),
    publicationStatus: z.enum(ACTIVITY_SEED_STATUSES).optional(),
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
    offers: z.array(confirmedOffer).max(20).optional(),
  }).superRefine((activity, ctx) => {
    const hasMin = activity.estimatedPriceMinMinor != null;
    const hasMax = activity.estimatedPriceMaxMinor != null;
    const hasCurrency = activity.estimatedPriceCurrency != null;
    if (hasMin !== hasMax || hasMin !== hasCurrency) {
      ctx.addIssue({
        code: 'custom',
        message: 'estimated price min, max, and currency must all be set or all be null',
        path: ['estimatedPriceMinMinor'],
      });
    }
    if (hasMin && hasMax && activity.estimatedPriceMinMinor! > activity.estimatedPriceMaxMinor!) {
      ctx.addIssue({
        code: 'custom',
        message: 'estimatedPriceMinMinor cannot exceed estimatedPriceMaxMinor',
        path: ['estimatedPriceMaxMinor'],
      });
    }
    if (
      activity.minAgeYears != null
      && activity.maxAgeYears != null
      && activity.minAgeYears > activity.maxAgeYears
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'minAgeYears cannot exceed maxAgeYears',
        path: ['maxAgeYears'],
      });
    }
  })).max(5000),
});

export type ActivitySeed = z.infer<typeof activitySeedSchema>;
export type ActivitySeedActivity = ActivitySeed['activities'][number];

export type ActivityMatchRow = {
  placeId: string;
  experienceId: string | null;
  externalKey: string | null;
  placeSlug: string | null;
  experienceSlug: string | null;
  googlePlaceId: string | null;
  destinationId: string;
  cityId: string | null;
  normalizedName: string | null;
};

/**
 * Google Place ID wins, then the place external key plus experience slug,
 * then destination+place slug, then the normalized venue name in the same city.
 * A matching place with a different experience slug is the same venue and a new experience.
 */
export function findExistingActivity(
  activity: {
    googlePlaceId?: string | null;
    externalKey: string;
    placeSlug?: string;
    experienceSlug: string;
    destinationId: string;
    cityId: string;
    nameEn: string;
  },
  existing: readonly ActivityMatchRow[],
): ActivityMatchRow | null {
  if (activity.googlePlaceId) {
    const byGoogle = existing.find((row) => row.googlePlaceId === activity.googlePlaceId);
    if (byGoogle) return byGoogle;
  }
  const samePlace = existing.filter((row) => row.externalKey === activity.externalKey);
  if (samePlace.length > 0) {
    return samePlace.find((row) => row.experienceSlug === activity.experienceSlug)
      ?? { ...samePlace[0]!, experienceId: null, experienceSlug: null, googlePlaceId: null };
  }
  if (activity.placeSlug) {
    const bySlug = existing.filter((row) =>
      row.destinationId === activity.destinationId
      && row.placeSlug === activity.placeSlug,
    );
    if (bySlug.length > 0) {
      return bySlug.find((row) => row.experienceSlug === activity.experienceSlug)
        ?? { ...bySlug[0]!, experienceId: null, experienceSlug: null, googlePlaceId: null };
    }
  }
  const normalized = normalizeVenueName(activity.nameEn);
  if (!normalized) return null;
  const sameName = existing.filter((row) =>
    row.destinationId === activity.destinationId
    && row.cityId === activity.cityId
    && row.normalizedName === normalized,
  );
  if (sameName.length === 0) return null;
  return sameName.find((row) => row.experienceSlug === activity.experienceSlug)
    ?? { ...sameName[0]!, experienceId: null, experienceSlug: null, googlePlaceId: null };
}

export { normalizeVenueName };
