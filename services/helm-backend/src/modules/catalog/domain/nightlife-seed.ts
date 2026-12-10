import { z } from 'zod';

/**
 * Nightlife seed "pending_review" maps to catalog pending_verification.
 * See nightlife-publish-bar.ts for publish gates.
 */

const ACCENTED = 'áàâäãåéèêëíìîïóòôöõúùûüýÿñç';
const PLAIN = 'aaaaaaeeeeiiiiooooouuuuyync';

/** Same folding as catalog.normalize_venue_name, so "Café del Mar" matches "cafe del mar". */
export function normalizeVenueName(name: string): string | null {
  let folded = name.toLowerCase();
  for (let i = 0; i < ACCENTED.length; i += 1) {
    folded = folded.replaceAll(ACCENTED[i]!, PLAIN[i]!);
  }
  const normalized = folded.replace(/[^a-z0-9]+/g, ' ').trim();
  return normalized.length > 0 ? normalized : null;
}

export const NIGHTLIFE_SEED_STATUSES = [
  'draft',
  'pending_review',
  'hold_quality_review',
  'quality_hold',
] as const;

export const NIGHTLIFE_VENUE_TYPES = [
  'nightclub',
  'techno_underground',
  'beach_club',
  'floating_beach_club',
  'sunset_lounge',
  'rooftop_bar',
  'cocktail_bar',
  'music_venue',
  'festival_venue',
  'bar_nightlife',
  'other',
] as const;

export const NIGHTLIFE_CURATION_CATEGORIES = [
  'nightclubs',
  'techno_underground',
  'house_electronic',
  'hip_hop_rnb',
  'beach_clubs',
  'floating_beach_clubs',
  'pool_parties',
  'sunset_lounges',
  'rooftop_bars',
  'luxury_nightlife',
  'live_music',
  'cocktail_bars',
  'must_visit',
  'signature_experience',
] as const;

export const NIGHTLIFE_PRICE_CATEGORIES = ['budget', 'moderate', 'premium', 'luxury'] as const;

export const NIGHTLIFE_PRIORITIES = ['must_visit', 'highly_recommended'] as const;

export const NIGHTLIFE_TAGS = [
  'nightlife',
  'electronic_music',
  'hip_hop',
  'techno',
  'beach_club',
  'rooftop',
  'sunset',
  'luxury',
  'pool_party',
  'romantic',
] as const;

const nullableUrl = z.string().url().nullable();

export const nightlifeSeedSchema = z.object({
  formatVersion: z.literal('helm.nightlife.seed.v1'),
  sourceLabel: z.string().min(1).max(200).optional(),
  venues: z
    .array(
      z
        .object({
          externalKey: z.string().min(1).max(200),
          googlePlaceId: z.string().min(1).max(200).nullable().optional(),
          destinationSlug: z.string().min(1).max(120),
          countryCode: z.string().length(2),
          citySlug: z.string().min(1).max(120),
          areaSlug: z.string().min(1).max(120).nullable().optional(),
          venueType: z.enum(NIGHTLIFE_VENUE_TYPES),
          curationCategories: z.array(z.enum(NIGHTLIFE_CURATION_CATEGORIES)).max(12).optional(),
          secondaryCategories: z.array(z.string().min(1).max(60)).max(20).optional(),
          slug: z.string().min(1).max(120),
          nameEn: z.string().min(1).max(200),
          nameAr: z.string().min(1).max(200).nullable().optional(),
          shortDescriptionEn: z.string().max(500).nullable().optional(),
          shortDescriptionAr: z.string().max(500).nullable().optional(),
          descriptionEn: z.string().max(10000).nullable().optional(),
          descriptionAr: z.string().max(10000).nullable().optional(),
          whatMakesItSpecialEn: z.string().max(5000).nullable().optional(),
          whatMakesItSpecialAr: z.string().max(5000).nullable().optional(),
          latitude: z.number().min(-90).max(90).nullable().optional(),
          longitude: z.number().min(-180).max(180).nullable().optional(),
          addressText: z.string().max(500).nullable().optional(),
          websiteUrl: nullableUrl.optional(),
          instagramUrl: nullableUrl.optional(),
          googleMapsUrl: nullableUrl.optional(),
          bookingUrl: nullableUrl.optional(),
          musicGenres: z.array(z.string().min(1).max(60)).max(30).optional(),
          atmosphereTags: z.array(z.string().min(1).max(60)).max(30).optional(),
          partyIntensity: z.number().int().min(1).max(5).nullable().optional(),
          priceCategory: z.enum(NIGHTLIFE_PRICE_CATEGORIES).nullable().optional(),
          helmPriority: z.enum(NIGHTLIFE_PRIORITIES).nullable().optional(),
          isSignatureExperience: z.boolean().optional(),
          isFeatured: z.boolean().optional(),
          publicationStatus: z.enum(NIGHTLIFE_SEED_STATUSES).optional(),
          openingHours: z
            .object({
              daily: z.object({ start: z.string(), end: z.string() }).nullable().optional(),
              weekly: z.record(z.string(), z.unknown()).optional(),
            })
            .nullable()
            .optional(),
          eventDependentHours: z.boolean().optional(),
          recommendedArrivalLocal: z
            .string()
            .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
            .nullable()
            .optional(),
          recommendedDurationMinutes: z.number().int().positive().max(24 * 60).nullable().optional(),
          minimumDurationMinutes: z.number().int().positive().max(24 * 60).nullable().optional(),
          maximumDurationMinutes: z.number().int().positive().max(24 * 60).nullable().optional(),
          dressCode: z.string().max(300).nullable().optional(),
          reservationPolicy: z.string().max(500).nullable().optional(),
          ageRestriction: z.number().int().min(0).max(99).nullable().optional(),
          ageRestrictionVerified: z.boolean().optional(),
          indoor: z.boolean().nullable().optional(),
          outdoor: z.boolean().nullable().optional(),
          swimmingPool: z.boolean().nullable().optional(),
          sunsetView: z.boolean().nullable().optional(),
          instagrammable: z.boolean().nullable().optional(),
          romantic: z.boolean().nullable().optional(),
          weatherDependent: z.boolean().nullable().optional(),
          boatTransferRequired: z.boolean().nullable().optional(),
          entryFeeMinMinor: z.number().int().nonnegative().nullable().optional(),
          entryFeeMaxMinor: z.number().int().nonnegative().nullable().optional(),
          averageSpendMinMinor: z.number().int().nonnegative().nullable().optional(),
          averageSpendMaxMinor: z.number().int().nonnegative().nullable().optional(),
          priceCurrency: z.string().length(3).nullable().optional(),
          priceIsEstimated: z.boolean().optional(),
          parentPlaceSlug: z.string().min(1).max(120).nullable().optional(),
          transferNotes: z.record(z.string(), z.unknown()).nullable().optional(),
          tags: z.array(z.enum(NIGHTLIFE_TAGS)).max(NIGHTLIFE_TAGS.length).optional(),
          sources: z
            .array(
              z.object({
                sourceType: z.enum([
                  'official_website',
                  'maps_listing',
                  'manual_research',
                  'other',
                ]),
                name: z.string().min(1).max(200),
                url: z.string().url().nullable().optional(),
                notes: z.string().max(1000).nullable().optional(),
                verificationStatus: z.enum(['unverified', 'verified', 'rejected', 'stale']).optional(),
              }),
            )
            .max(20)
            .optional(),
          rating: z
            .object({
              value: z.number().min(0).max(10),
              scale: z.number().positive().default(5),
              reviewCount: z.number().int().nonnegative().nullable().optional(),
              platform: z.string().min(1).max(80),
              observedAt: z.string().date(),
            })
            .nullable()
            .optional(),
        })
        .superRefine((venue, ctx) => {
          const hasMin = venue.averageSpendMinMinor != null;
          const hasMax = venue.averageSpendMaxMinor != null;
          const hasCurrency = venue.priceCurrency != null;
          if (hasMin !== hasMax || (hasMin && !hasCurrency)) {
            ctx.addIssue({
              code: 'custom',
              message:
                'averageSpendMinMinor, averageSpendMaxMinor, and priceCurrency must all be set together',
              path: ['averageSpendMinMinor'],
            });
          }
          if (hasMin && hasMax && venue.averageSpendMinMinor! > venue.averageSpendMaxMinor!) {
            ctx.addIssue({
              code: 'custom',
              message: 'averageSpendMinMinor cannot exceed averageSpendMaxMinor',
              path: ['averageSpendMaxMinor'],
            });
          }
          const entryMin = venue.entryFeeMinMinor != null;
          const entryMax = venue.entryFeeMaxMinor != null;
          if (entryMin !== entryMax) {
            ctx.addIssue({
              code: 'custom',
              message: 'entryFeeMinMinor and entryFeeMaxMinor must both be set or both null',
              path: ['entryFeeMinMinor'],
            });
          }
          if (entryMin && entryMax && venue.entryFeeMinMinor! > venue.entryFeeMaxMinor!) {
            ctx.addIssue({
              code: 'custom',
              message: 'entryFeeMinMinor cannot exceed entryFeeMaxMinor',
              path: ['entryFeeMaxMinor'],
            });
          }
        }),
    )
    .max(500),
});

export type NightlifeSeed = z.infer<typeof nightlifeSeedSchema>;
export type NightlifeSeedVenue = NightlifeSeed['venues'][number];

export type NightlifeMatchRow = {
  placeId: string;
  externalKey: string | null;
  googlePlaceId: string | null;
  destinationId: string;
  cityId: string | null;
  normalizedName: string | null;
  slug: string;
};

export function findExistingNightlifeVenue(
  venue: {
    googlePlaceId?: string | null;
    externalKey: string;
    destinationId: string;
    cityId: string | null;
    nameEn: string;
    slug: string;
  },
  existing: readonly NightlifeMatchRow[],
): NightlifeMatchRow | null {
  if (venue.googlePlaceId) {
    const byGoogle = existing.find((row) => row.googlePlaceId === venue.googlePlaceId);
    if (byGoogle) return byGoogle;
  }
  const byKey = existing.find((row) => row.externalKey === venue.externalKey);
  if (byKey) return byKey;
  const bySlug = existing.find(
    (row) => row.destinationId === venue.destinationId && row.slug === venue.slug,
  );
  if (bySlug) return bySlug;
  const normalized = normalizeVenueName(venue.nameEn);
  if (!normalized || !venue.cityId) return null;
  return (
    existing.find(
      (row) =>
        row.destinationId === venue.destinationId &&
        row.cityId === venue.cityId &&
        row.normalizedName === normalized,
    ) ?? null
  );
}

/** Planner duration defaults (minutes) for the Phuket flagship nightlife set. */
export const PHUKET_NIGHTLIFE_DURATION_DEFAULTS: Readonly<Record<string, number>> = {
  'illuzion-phuket': 210,
  'sugar-club-phuket': 180,
  'shelter-phuket': 180,
  'cafe-del-mar-phuket': 240,
  'yona-beach-club-phuket': 300,
  'barra-cuda-beach-club-phuket': 240,
  'catch-beach-club-phuket': 240,
  'fira-beach-club-phuket': 150,
  'baba-nest-phuket': 120,
};
