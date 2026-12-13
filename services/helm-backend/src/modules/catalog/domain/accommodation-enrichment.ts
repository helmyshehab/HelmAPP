import { z } from 'zod';

const candidateId = z.string().regex(/^(?:HLM-(?:BKK|HKT)-(?:HTL|APT)-\d{3}|krabi_[a-z0-9_]+)$/);

const candidateSchema = z.object({
  id: candidateId,
  name: z.string().trim().min(2).max(200),
  country: z.literal('Thailand'),
  city: z.enum(['Bangkok', 'Phuket', 'Krabi']),
  candidate_type: z.enum(['hotel_or_resort', 'managed_apartment_candidate']),
  target_tier: z.enum(['budget', 'comfort', 'core', 'premium', 'luxury']).optional(),
  target_nightly_usd: z.tuple([z.number().positive(), z.number().positive()]).optional(),
  is_published: z.literal(false),
  verified_data: z.object({}).passthrough(),
}).passthrough();

export type AccommodationCandidate = z.infer<typeof candidateSchema>;
export const providerToken = z.string().regex(/^[A-Za-z0-9_-]{1,512}$/);

export function normalizedHotelName(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function parseAccommodationCandidates(input: unknown): AccommodationCandidate[] {
  const { records } = z.object({ records: z.array(candidateSchema).min(1) }).parse(input);
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const record of records) {
    const cityCode = record.city === 'Bangkok' ? 'BKK' : 'HKT';
    const typeCode = record.candidate_type === 'hotel_or_resort' ? 'HTL' : 'APT';
    const identity = record.city + '|' + normalizedHotelName(record.name);
    const matchesId = record.city === 'Krabi' ? record.id.startsWith('krabi_') :
      record.id.startsWith('HLM-' + cityCode + '-' + typeCode + '-');
    const range = record.target_nightly_usd;
    if (!matchesId || (record.city !== 'Krabi' && (!range || !record.target_tier)) ||
        (range != null && range[0] > range[1]) ||
        ids.has(record.id) || names.has(identity)) {
      throw new Error('Inconsistent or duplicate accommodation candidate ' + record.id);
    }
    ids.add(record.id);
    names.add(identity);
  }
  return records;
}

const coordinate = z.object({
  latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
});
const officialIdentitySchema = z.object({
  canonicalName: z.string().min(2).max(240),
  address: z.string().min(5).max(500),
  coordinates: coordinate.optional(),
  sourceUrl: z.string().url().startsWith('https://'),
  verifiedOn: z.string().date(),
}).strict();

export type OfficialAccommodationIdentity = z.infer<typeof officialIdentitySchema>;
export const officialAccommodationIdentities = z.record(
  candidateId, officialIdentitySchema,
);
const providerProperty = z.object({
  name: z.string().max(240),
  property_token: providerToken,
  address: z.string().max(500).optional(),
  gps_coordinates: coordinate.optional(),
  link: z.string().url().max(1000).optional(),
  place_id: z.string().max(200).optional(),
  overall_rating: z.number().min(0).max(5).optional(),
  reviews: z.number().int().nonnegative().optional(),
  amenities: z.array(z.string().max(150)).max(100).optional(),
  check_in_time: z.string().max(32).optional(),
  check_out_time: z.string().max(32).optional(),
});
export type ProviderProperty = z.infer<typeof providerProperty>;
export type StayWindow = { checkIn: string; checkOut: string };

function validLocality(property: ProviderProperty, city: AccommodationCandidate['city']) {
  const coordinates = property.gps_coordinates;
  if (!coordinates) return false;
  const { latitude, longitude } = coordinates;
  if (city === 'Bangkok') return latitude >= 13.4 && latitude <= 14.1 &&
    longitude >= 100.2 && longitude <= 100.95;
  if (city === 'Krabi') return latitude >= 7.85 && latitude <= 8.22 &&
    longitude >= 98.62 && longitude <= 99.08;
  return latitude >= 7.73 && latitude <= 8.24 && longitude >= 98.23 && longitude <= 98.46;
}

function closeCoordinates(a: z.infer<typeof coordinate>, b: z.infer<typeof coordinate>, tolerance: number) {
  return Math.abs(a.latitude - b.latitude) <= tolerance && Math.abs(a.longitude - b.longitude) <= tolerance;
}

function hasOfficialLocation(property: ProviderProperty, official: OfficialAccommodationIdentity) {
  if (official.coordinates) {
    return property.gps_coordinates != null && closeCoordinates(property.gps_coordinates, official.coordinates, 0.002);
  }
  // Listings often omit the street address. Only the detail response can confirm an address-only lead.
  const building = official.address.match(/^\s*(\d{2,4}(?:\/\d+)?)\b/)?.[1];
  const postcode = official.address.match(/\b8\d{4}\b/)?.[0];
  const address = property.address;
  if (!address || !building || !postcode || !/\bkrabi\b/i.test(address)) return false;
  const listedBuilding = address.match(/^\s*(\d{2,4}(?:\/\d+)?)\b/)?.[1];
  if (listedBuilding !== building) return false;
  if (address.match(/\b8\d{4}\b/)?.[0] === postcode) return true;
  // A matching house number on the hotel's own website can corroborate a postal discrepancy.
  if (!property.link) return false;
  const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');
  return host(property.link) === host(official.sourceUrl);
}

export function resolveAccommodationProperty(
  candidate: AccommodationCandidate, response: unknown, official?: OfficialAccommodationIdentity,
  requestedMode?: 'hotel' | 'vacation_rental',
) {
  if (candidate.city === 'Krabi' && !official) return { reason: 'no_exact_name_and_location' } as const;
  const parsed = z.object({ properties: z.array(z.unknown()).default([]) }).safeParse(response);
  if (!parsed.success) return { reason: 'invalid_provider_response' } as const;
  const acceptable = new Map<string, ProviderProperty>();
  for (const row of [response, ...parsed.data.properties]) {
    const type = (row as { type?: unknown } | null)?.type;
    if ((type === 'hotel' && requestedMode === 'vacation_rental') ||
        (type === 'vacation rental' && requestedMode === 'hotel')) continue;
    const hit = providerProperty.safeParse(row);
    if (!hit.success) continue;
    const property = hit.data;
    const name = normalizedHotelName(property.name);
    const matchesName = name === normalizedHotelName(candidate.name) ||
      (official != null && name === normalizedHotelName(official.canonicalName));
    if (matchesName && validLocality(property, candidate.city) &&
        (official == null || (!official.coordinates && !property.address) || hasOfficialLocation(property, official))) {
      acceptable.set(property.property_token, property);
    }
  }
  if (acceptable.size !== 1) {
    return { reason: acceptable.size ? 'multiple_exact_properties' : 'no_exact_name_and_location' } as const;
  }
  return { property: [...acceptable.values()][0]! } as const;
}

export function verifyAccommodationDetail(
  candidate: AccommodationCandidate, selected: ProviderProperty, raw: unknown, official?: OfficialAccommodationIdentity,
) {
  if (candidate.city === 'Krabi' && !official) return null;
  const parsed = providerProperty.safeParse(raw);
  if (!parsed.success) return null;
  const property = parsed.data;
  if (selected.property_token !== property.property_token ||
      normalizedHotelName(property.name) !== normalizedHotelName(selected.name) ||
      !validLocality(property, candidate.city) || !property.address ||
      (official != null && !hasOfficialLocation(property, official))) return null;
  if (selected.gps_coordinates && !closeCoordinates(selected.gps_coordinates, property.gps_coordinates!, 0.005)) {
    return null;
  }
  return property;
}

export function readAccommodationPrice(raw: unknown, window: StayWindow, market: string, token: string) {
  const amount = z.number().positive().max(1_000_000);
  const parsed = z.object({
    property_token: z.literal(token),
    search_metadata: z.object({ id: z.string().min(1).max(100), status: z.literal('Success') }),
    search_parameters: z.object({
      gl: z.literal(market), currency: z.literal('USD'),
      adults: z.coerce.number().pipe(z.literal(2)), children: z.coerce.number().pipe(z.literal(0)),
      check_in_date: z.literal(window.checkIn), check_out_date: z.literal(window.checkOut),
    }),
    total_rate: z.object({
      extracted_before_taxes_fees: amount.optional(),
      extracted_after_taxes_fees: amount,
    }),
  }).safeParse(raw);
  if (!parsed.success) return null;
  const { total_rate: rate, search_metadata: metadata } = parsed.data;
  return {
    searchId: metadata.id,
    totalMinor: Math.round(rate.extracted_after_taxes_fees * 100),
    beforeTaxesMinor: rate.extracted_before_taxes_fees == null
      ? null : Math.round(rate.extracted_before_taxes_fees * 100),
  };
}

export function accommodationWindows(now: Date, months: number, includeWeekends: boolean): StayWindow[] {
  const windows = [];
  for (let index = 1; index <= months; index++) {
    for (const dayOfWeek of includeWeekends ? [1, 5] : [1]) {
      const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + index, 1));
      date.setUTCDate(1 + ((dayOfWeek - date.getUTCDay() + 7) % 7));
      const checkIn = date.toISOString().slice(0, 10);
      date.setUTCDate(date.getUTCDate() + 3);
      windows.push({ checkIn, checkOut: date.toISOString().slice(0, 10) });
    }
  }
  return windows;
}

export function summarizePrices(samples: number[]) {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    count: sorted.length, min: sorted[0], max: sorted.at(-1),
    average: Math.round(sorted.reduce((sum, value) => sum + value, 0) / sorted.length),
    median: sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2),
    confidence: sorted.length >= 2 ? 'limited' : 'insufficient',
  };
}
