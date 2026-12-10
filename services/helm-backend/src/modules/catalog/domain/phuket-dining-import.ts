import { diningSeedSchema, DINING_TAGS, type DiningSeed } from './dining-seed';

const AREAS: Record<string, string> = {
  'Old Town': 'phuket-town',
  'Phuket Town': 'phuket-town',
  Chalong: 'chalong',
  Patong: 'patong',
  Wichit: 'wichit',
  Kata: 'kata',
  'Kata Noi': 'kata-noi',
  'Rang Hill': 'rang-hill',
};

const ARABIC_NAMES: Record<string, string> = {
  'phuket-001': 'ون تشون',
  'phuket-002': 'تو كاب كاو',
  'phuket-003': 'جو بينز',
  'phuket-004': 'مور مو دونغ',
  'phuket-005': 'تاباس كافيه',
  'phuket-006': 'دروب إسبريسو',
  'phuket-007': 'نيو داي',
  'phuket-008': 'كافيه فوكيت فيوبوينت',
  'phuket-009': 'ثري مونكيز',
  'phuket-010': 'بابون فوكيت',
  'phuket-011': 'لا غريتا',
  'phuket-012': 'مطبخ موم تري',
  'phuket-013': 'ذا بوت هاوس',
  'phuket-014': 'تونكا كافيه',
};

const TRAVELER_FIELDS = [
  'description',
  'rating',
  'review_count',
  'cuisines',
  'estimated_standard_meal_cost',
  'recommended_dishes',
  'helm_recommended_order',
  'best_visit_time',
  'menu_url',
  'official_website_url',
  'google_maps_url',
  'opening_hours',
  'image_urls',
  'latitude',
  'longitude',
] as const;

type RawDish = {
  name?: string;
  price_min?: number | null;
  price_max?: number | null;
  verification_status?: string | null;
};

type RawVenue = {
  seed_key: string;
  name: string;
  area: string;
  venue_type: string;
  categories?: string[];
  cuisines?: string[];
  description?: string | null;
  rating?: number | null;
  review_count?: number | null;
  currency?: string | null;
  estimated_light_meal_cost?: number | null;
  estimated_standard_meal_cost?: number | null;
  estimated_premium_meal_cost?: number | null;
  price_verification_status?: string | null;
  recommended_dishes?: RawDish[];
  signature_drinks?: RawDish[];
  helm_recommended_order?: string[];
  menu_url?: string | null;
  official_website_url?: string | null;
  google_maps_url?: string | null;
  google_place_id?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  source_urls?: string[];
  url_verification_status?: string | null;
  best_visit_time?: string | null;
  tags?: string[];
  halal_status?: string | null;
  reservation_recommended?: boolean | null;
  service_charge_percentage?: number | null;
  tax_percentage?: number | null;
  minimum_spend?: number | null;
  opening_hours?: {
    daily?: { start?: string; end?: string } | null;
    weekly?: Record<
      string,
      { closed?: boolean; windows?: Array<{ start?: string; end?: string }> }
    >;
  } | null;
  instagram_url?: string | null;
  image_urls?: string[];
  last_verified_at?: string | null;
  publication_status?: string | null;
};

type RawDataset = {
  currency?: string;
  venues?: RawVenue[];
};

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** THB major units to minor units. Null stays null. */
export function thbToMinor(value: number | null | undefined, field: string): number | null {
  if (value == null) return null;
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative whole baht amount`);
  }
  return value * 100;
}

function slugify(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!slug) throw new Error(`Cannot slug ${name}`);
  return slug.slice(0, 120);
}

function clockWindow(value: string | null | undefined): { daily: { start: string; end: string } } | null {
  if (!value) return null;
  const match = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(value.trim());
  if (!match || !CLOCK.test(match[1]!) || !CLOCK.test(match[2]!)) return null;
  return { daily: { start: match[1]!, end: match[2]! } };
}

function dishPrice(dish: RawDish, field: string): { priceMinMinor: number | null; priceMaxMinor: number | null; currency: 'THB' | null } {
  const min = thbToMinor(dish.price_min, field);
  const max = thbToMinor(dish.price_max, field);
  if (min == null && max == null) return { priceMinMinor: null, priceMaxMinor: null, currency: null };
  return {
    priceMinMinor: min ?? max,
    priceMaxMinor: max ?? min,
    currency: 'THB',
  };
}

function hostName(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/**
 * Map the Phuket dining dataset onto helm.dining.seed.v1.
 * Nulls stay null. Meal and dish amounts stay in THB minor units.
 * New rows are pending review. This does not publish them.
 */
export function phuketDiningSeedFromDataset(raw: unknown): DiningSeed {
  const dataset = raw as RawDataset;
  if (dataset.currency != null && dataset.currency !== 'THB') {
    throw new Error('Dining dataset currency must stay THB');
  }
  const venues = dataset.venues ?? [];
  const seed = {
    formatVersion: 'helm.dining.seed.v1' as const,
    sourceLabel: 'Phuket curated dining dataset, pending review',
    venues: venues.map((venue) => {
      const nameAr = ARABIC_NAMES[venue.seed_key];
      if (!nameAr) throw new Error(`No Arabic name for ${venue.seed_key}`);
      const areaSlug = AREAS[venue.area];
      if (!areaSlug) throw new Error(`No Phuket area for ${venue.area}`);
      if (venue.currency != null && venue.currency !== 'THB') {
        throw new Error(`${venue.seed_key} currency must stay THB`);
      }
      if (venue.publication_status !== 'pending_review') {
        throw new Error(`${venue.seed_key} must stay pending review`);
      }
      const tags = venue.tags ?? [];
      for (const tag of tags) {
        if (!(DINING_TAGS as readonly string[]).includes(tag)) {
          throw new Error(`${venue.seed_key} has an unknown tag ${tag}`);
        }
      }
      const recommended = new Set(venue.helm_recommended_order ?? []);
      const dishes = [
        ...(venue.recommended_dishes ?? []).map((dish) => ({ dish, kind: 'dish' as const })),
        ...(venue.signature_drinks ?? []).map((dish) => ({ dish, kind: 'drink' as const })),
      ].map(({ dish, kind }, index) => {
        if (!dish.name) throw new Error(`${venue.seed_key} dish ${index} has no name`);
        return {
          name: dish.name,
          kind,
          ...dishPrice(dish, `${venue.seed_key} ${dish.name}`),
          verificationStatus: dish.verification_status ?? null,
          recommended: recommended.has(dish.name),
        };
      });
      const light = thbToMinor(venue.estimated_light_meal_cost, `${venue.seed_key} light meal`);
      const standard = thbToMinor(venue.estimated_standard_meal_cost, `${venue.seed_key} standard meal`);
      const premium = thbToMinor(venue.estimated_premium_meal_cost, `${venue.seed_key} premium meal`);
      const category = venue.venue_type === 'cafe' ? 'cafe' as const : 'restaurant' as const;
      const venueKind = venue.venue_type === 'both'
        ? 'hybrid' as const
        : venue.venue_type === 'cafe'
          ? 'cafe' as const
          : 'restaurant' as const;
      if (venue.venue_type !== 'both' && venue.venue_type !== 'cafe' && venue.venue_type !== 'restaurant') {
        throw new Error(`${venue.seed_key} has an unknown venue type`);
      }
      const rawHours = venue.opening_hours;
      let hours: { daily?: { start: string; end: string }; weekly?: Record<string, unknown> } | null = null;
      if (rawHours?.daily?.start && rawHours.daily.end
        && CLOCK.test(rawHours.daily.start)
        && CLOCK.test(rawHours.daily.end)) {
        hours = { daily: { start: rawHours.daily.start, end: rawHours.daily.end } };
        if (rawHours.weekly) hours.weekly = rawHours.weekly;
      } else if (rawHours?.weekly) {
        hours = { weekly: rawHours.weekly };
      }
      return {
        externalKey: venue.seed_key,
        googlePlaceId: venue.google_place_id ?? null,
        destinationSlug: 'phuket',
        countryCode: 'TH',
        citySlug: 'phuket',
        areaSlug,
        category,
        venueKind,
        curationCategories: venue.categories ?? [],
        slug: slugify(venue.name),
        nameEn: venue.name,
        nameAr,
        shortDescriptionEn: venue.description ?? null,
        shortDescriptionAr: null,
        descriptionEn: venue.description ?? null,
        descriptionAr: null,
        latitude: venue.latitude ?? null,
        longitude: venue.longitude ?? null,
        addressText: null,
        contactPhone: null,
        websiteUrl: venue.official_website_url ?? null,
        instagramUrl: venue.instagram_url ?? null,
        googleMapsUrl: venue.google_maps_url ?? null,
        priceLevel: null,
        priceMinMinor: null,
        priceMaxMinor: null,
        priceCurrency: null,
        cuisineTypes: venue.cuisines ?? [],
        mealTypes: [],
        dietaryOptions: [],
        openingHours: hours,
        recommendedVisitWindows: clockWindow(venue.best_visit_time),
        tags,
        publicationStatus: 'pending_review' as const,
        lightMealMinor: light,
        standardMealMinor: standard,
        premiumMealMinor: premium,
        mealCurrency: light != null || standard != null || premium != null ? 'THB' as const : null,
        priceVerificationStatus: venue.price_verification_status ?? null,
        urlVerificationStatus: venue.url_verification_status ?? null,
        bestVisitTime: venue.best_visit_time ?? null,
        menuUrl: venue.menu_url ?? null,
        halalStatus: venue.halal_status ?? null,
        reservationRecommended: venue.reservation_recommended ?? null,
        serviceChargePercentage: venue.service_charge_percentage ?? null,
        taxPercentage: venue.tax_percentage ?? null,
        minimumSpendMinor: thbToMinor(venue.minimum_spend, `${venue.seed_key} minimum spend`),
        recommendedOrder: venue.helm_recommended_order ?? [],
        imageUrls: venue.image_urls ?? [],
        lastVerifiedAt: venue.last_verified_at ?? null,
        dishes,
        sources: (venue.source_urls ?? []).map((url) => ({
          sourceType: 'other' as const,
          name: hostName(url),
          url,
          notes: venue.url_verification_status
            ? `url_verification_status=${venue.url_verification_status}`
            : null,
          verificationStatus: 'unverified' as const,
        })),
      };
    }),
  };
  return diningSeedSchema.parse(seed);
}

export function diningDatasetReport(raw: unknown): {
  venues: number;
  dishes: number;
  missing: Record<string, number>;
} {
  const venues = ((raw as RawDataset).venues ?? []);
  const missing: Record<string, number> = {};
  for (const field of TRAVELER_FIELDS) missing[field] = 0;
  let dishes = 0;
  for (const venue of venues) {
    dishes += (venue.recommended_dishes?.length ?? 0) + (venue.signature_drinks?.length ?? 0);
    for (const field of TRAVELER_FIELDS) {
      const value = venue[field as keyof RawVenue];
      const empty = value == null || (Array.isArray(value) && value.length === 0);
      if (empty) missing[field] = (missing[field] ?? 0) + 1;
    }
  }
  return { venues: venues.length, dishes, missing };
}
