import { isPlaceCategory, type PlaceCategory } from './categories';
import { normalizeMatchText, type IntakeReviewIssue } from './intake-normalize';

const CATEGORY_ALIASES: Record<string, PlaceCategory> = {
  accommodation: 'accommodation',
  hotel: 'accommodation',
  resort: 'accommodation',
  villa: 'accommodation',
  stay: 'accommodation',
  lodging: 'accommodation',
  restaurant: 'restaurant',
  dining: 'restaurant',
  cafe: 'cafe',
  coffee: 'cafe',
  bar: 'bar',
  beach_club: 'beach_club',
  beachclub: 'beach_club',
  attraction: 'attraction',
  landmark: 'attraction',
  museum: 'attraction',
  activity: 'activity',
  tour: 'activity',
  experience: 'activity',
  nightlife: 'nightlife',
  club: 'nightlife',
  transport: 'transport',
  transfer: 'transport',
};

/**
 * Resolve category without inventing. Ambiguous or unknown → review issue.
 */
export function resolvePlaceCategory(input: {
  category?: string;
  inventoryType?: string;
}): { category: PlaceCategory | null; issues: IntakeReviewIssue[] } {
  const issues: IntakeReviewIssue[] = [];
  const candidates = [input.category, input.inventoryType]
    .map((v) => (v ? normalizeMatchText(v).replace(/\s+/g, '_') : ''))
    .filter(Boolean);

  if (candidates.length === 0) {
    return {
      category: null,
      issues: [
        {
          code: 'missing_category',
          field: 'category',
          message:
            'category or inventory_type is required before create; staff must resolve',
        },
      ],
    };
  }

  const resolved = new Set<PlaceCategory>();
  for (const raw of candidates) {
    if (isPlaceCategory(raw)) {
      resolved.add(raw);
      continue;
    }
    const alias = CATEGORY_ALIASES[raw];
    if (alias) {
      resolved.add(alias);
      continue;
    }
    issues.push({
      code: 'unknown_category',
      field: 'category',
      message: `Unrecognized category/inventory_type '${raw}' — do not invent; staff must resolve`,
    });
  }

  if (resolved.size === 1) {
    return { category: [...resolved][0]!, issues };
  }
  if (resolved.size > 1) {
    return {
      category: null,
      issues: [
        ...issues,
        {
          code: 'ambiguous_category',
          field: 'category',
          message: `Ambiguous category values: ${[...resolved].join(', ')}`,
        },
      ],
    };
  }
  return { category: null, issues };
}

export function defaultSubcategory(category: PlaceCategory): string {
  switch (category) {
    case 'accommodation':
      return 'hotel';
    case 'restaurant':
      return 'restaurant';
    case 'cafe':
      return 'cafe';
    case 'bar':
      return 'bar';
    case 'beach_club':
      return 'beach_club';
    case 'attraction':
      return 'landmark';
    case 'activity':
      return 'tour';
    case 'nightlife':
      return 'nightclub';
    case 'transport':
      return 'local';
    default:
      return 'general';
  }
}

const SOURCE_TYPE_ALIASES: Record<
  string,
  | 'official_website'
  | 'hotel_website'
  | 'booking_platform'
  | 'maps_listing'
  | 'manual_research'
  | 'direct_confirmation'
  | 'partner_feed'
  | 'other'
> = {
  official_website: 'official_website',
  official: 'official_website',
  hotel_website: 'hotel_website',
  booking_platform: 'booking_platform',
  booking: 'booking_platform',
  airbnb: 'booking_platform',
  klook: 'booking_platform',
  getyourguide: 'booking_platform',
  maps_listing: 'maps_listing',
  google_maps: 'maps_listing',
  maps: 'maps_listing',
  manual_research: 'manual_research',
  manual: 'manual_research',
  direct_confirmation: 'direct_confirmation',
  partner_feed: 'partner_feed',
  other: 'other',
};

export function resolveSourceType(raw: string | undefined): {
  sourceType:
    | 'official_website'
    | 'hotel_website'
    | 'booking_platform'
    | 'maps_listing'
    | 'manual_research'
    | 'direct_confirmation'
    | 'partner_feed'
    | 'other';
  issue?: IntakeReviewIssue;
} {
  if (!raw?.trim()) return { sourceType: 'other' };
  const key = normalizeMatchText(raw).replace(/\s+/g, '_');
  const mapped = SOURCE_TYPE_ALIASES[key];
  if (!mapped) {
    return {
      sourceType: 'other',
      issue: {
        code: 'unknown_source_type',
        field: 'source_type',
        message: `Unrecognized source_type '${raw}' stored as other`,
      },
    };
  }
  return { sourceType: mapped };
}
