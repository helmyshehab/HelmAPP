import { isPlaceCategory, type PlaceCategory } from './categories';
import { validateCatalogImport } from './import-format';

/**
 * Read-only adapter for helm_expansion_seed_v2.json.
 * Research records stay separate from catalog inventory.
 * Nothing in this module is verified, approved, published, or applied.
 */
export const EXPANSION_RESEARCH_FORMAT = 'helm.expansion.research.v2' as const;
export const EXPANSION_SEED_SCHEMA = 'seed-2-research' as const;
export const CATALOG_IMPORT_FORMAT = 'helm.catalog.import.v1' as const;

const SOURCE_FILE = 'helm_expansion_seed_v2.json';

const REQUIRED_SECTIONS = [
  'destinations',
  'places',
  'itineraries',
  'transfers',
  'experience_research_queue',
  'villa_targets',
  'collections',
  'neighborhood_research',
  'quality_policy',
] as const;

const PROMOTED_STATUSES = new Set([
  'verified',
  'approved',
  'published',
  'active',
]);

const REQUESTED_PLACE_CATEGORIES = [
  'accommodation',
  'dining',
  'activity',
  'nightlife',
  'sunset',
  'shopping',
  'wellness',
  'cultural',
  'nature',
  'adventure',
  'photography',
  'day_pass',
  'villa_candidate',
  'hidden_gem',
  'sunrise',
  'sports',
  'local_specialty',
] as const;

const REQUESTED_EXPERIENCE_CATEGORIES = [
  'signature_experience',
  'photography',
  'romantic',
  'wellness',
  'cultural_workshop',
  'practical_service',
  'event',
  'hidden_gem',
  'sunrise',
  'sports',
] as const;

const REQUIRED_AIRPORTS: Record<string, readonly string[]> = {
  bangkok: ['BKK', 'DMK'],
  phuket: ['HKT'],
  krabi: ['KBV'],
  uluwatu: ['DPS'],
  canggu: ['DPS'],
  ubud: ['DPS'],
  seminyak: ['DPS'],
  istanbul: ['IST', 'SAW'],
  trabzon: ['TZX'],
  cappadocia: ['NAV', 'ASR'],
};

const REQUIRED_CORRIDORS: readonly {
  from: string;
  to: string;
  mode: string;
}[] = [
  { from: 'bangkok', to: 'krabi', mode: 'flight_with_connections_if_needed' },
  { from: 'krabi', to: 'phuket', mode: 'ferry_or_road' },
  { from: 'phuket', to: 'krabi', mode: 'ferry_or_road' },
  { from: 'uluwatu', to: 'canggu', mode: 'road' },
  { from: 'canggu', to: 'ubud', mode: 'road' },
  { from: 'ubud', to: 'seminyak', mode: 'road' },
  { from: 'seminyak', to: 'uluwatu', mode: 'road' },
  { from: 'istanbul', to: 'trabzon', mode: 'flight_with_connections_if_needed' },
  { from: 'istanbul', to: 'cappadocia', mode: 'flight_with_connections_if_needed' },
  { from: 'trabzon', to: 'cappadocia', mode: 'flight_with_connections_if_needed' },
];

const ROUTE_MODES = new Set([
  'road',
  'flight_with_connections_if_needed',
  'ferry_or_road',
]);

export type EvidenceState = 'unknown' | 'explicitly_unverified' | 'claimed_without_evidence';

export type ReviewDisposition = 'quarantine' | 'invalid' | 'review' | 'ready';

export type InventoryAction =
  | 'proposed_create'
  | 'proposed_update'
  | 'skip'
  | 'conflict'
  | 'duplicate'
  | 'not_inventory';

export type Issue = { path: string; message: string };

export type ProtectedFieldNote = {
  helmId: string;
  field: 'manualPrice';
  reason: 'null_seed_cannot_clear_approved_value';
  retained: { amount: number; currency: string };
};

export type IdentityLinkClass =
  | 'helm_key'
  | 'approved_external_key'
  | 'verified_supplier'
  | 'official_identity'
  | 'unverified_candidate';

export type IdentityRecord = {
  helmId: string;
  destinationId: string;
  externalKeys: string[];
  supplierKey: string | null;
  officialUrl: string | null;
  normalizedName: string;
  linkClass: IdentityLinkClass;
  protectedManualPrice: { amount: number; currency: string } | null;
};

export type ProposedIdentityLink = {
  helmId: string;
  method: 'helm_or_approved_key' | 'verified_supplier_or_official' | 'candidate_suggestion';
  reviewRequired: boolean;
  sameDestination: boolean;
};

type IdentityMatch = {
  kind: 'none' | 'linked' | 'suggestion' | 'duplicate_suggestion' | 'conflict';
  links: ProposedIdentityLink[];
  protectedFields: ProtectedFieldNote[];
  flags: string[];
};

export type ResearchAlias = {
  value: string;
  kind: 'seed_slug';
  verified: false;
};

export type ResearchProvenance = {
  sourceFile: typeof SOURCE_FILE;
  schemaVersion: typeof EXPANSION_SEED_SCHEMA;
  sourceType: 'manual_research';
  sourceUrls: string[];
  collectedAt: null;
  publicationAllowed: false;
};

type ReviewState = {
  disposition: ReviewDisposition;
  inventoryAction: InventoryAction;
  applicable: false | true;
  flags: string[];
  blockers: string[];
  identityLinks: ProposedIdentityLink[];
  protectedFields: ProtectedFieldNote[];
};

export type NormalizedPrice = {
  amount: number | null;
  currency: string | null;
  basis: string | null;
  occupancy: null;
  taxIncluded: null;
  quote: false;
};

export type ResearchRecord = {
  formatVersion: typeof EXPANSION_RESEARCH_FORMAT;
  recordType: string;
  seedId: string;
  researchOnly: true;
  publicationStatus: 'not_promoted';
  verificationStatus: 'not_verified';
  approvalStatus: 'not_approved';
  timezone: null;
  timezoneStatus: 'unknown';
  provenance: ResearchProvenance;
  review: ReviewState;
  [key: string]: unknown;
};

export type CorridorCoverage = {
  from: string;
  to: string;
  mode: string;
  present: boolean;
};

export type DryRunPreview = {
  formatVersion: typeof EXPANSION_RESEARCH_FORMAT;
  catalogImportFormat: typeof CATALOG_IMPORT_FORMAT;
  applyAuthorized: false;
  sourceSha256: string | null;
  fileFlags: string[];
  errors: Issue[];
  counts: {
    records: number;
    proposedCreate: number;
    proposedUpdate: number;
    skip: number;
    conflict: number;
    duplicate: number;
    invalid: number;
    quarantine: number;
    review: number;
    applicable: number;
    proposedIdentityLinks: number;
  };
  quarantine: string[];
  invalid: string[];
  genericConcepts: string[];
  airports: { destinationId: string; code: string; present: boolean }[];
  corridors: CorridorCoverage[];
  categoryGaps: { destinationId: string; category: string; section: 'places' | 'experiences' }[];
  baliSeedLeads: {
    destinationId: string;
    accommodationRows: number;
    villaLeads: number;
    unclassifiedAccommodation: number;
    verifiedExactUnits: 0;
  }[];
  rows: {
    seedId: string;
    recordType: string;
    disposition: ReviewDisposition;
    inventoryAction: InventoryAction;
    applicable: boolean;
    flags: string[];
    blockers: string[];
    identityLinks: ProposedIdentityLink[];
    protectedFields: ProtectedFieldNote[];
  }[];
};

export type AdaptationResult = {
  ok: boolean;
  formatVersion: typeof EXPANSION_RESEARCH_FORMAT;
  errors: Issue[];
  fileFlags: string[];
  sourceSha256: string | null;
  records: ResearchRecord[];
  preview: DryRunPreview;
};

export type AdaptOptions = {
  identityIndex?: readonly IdentityRecord[];
  sourceSha256?: string | null;
};

type DestinationFact = {
  id: string;
  name: string;
  countryCode: string;
  region: string | null;
  airportCodes: string[];
  areas: string[];
  mode: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function normalizeName(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '').toLowerCase();
}

function baseReview(disposition: ReviewDisposition, action: InventoryAction, flags: string[] = [], blockers: string[] = []): ReviewState {
  return {
    disposition,
    inventoryAction: action,
    applicable: false,
    flags,
    blockers,
    identityLinks: [],
    protectedFields: [],
  };
}

function provenance(sourceUrls: string[] = []): ResearchProvenance {
  return {
    sourceFile: SOURCE_FILE,
    schemaVersion: EXPANSION_SEED_SCHEMA,
    sourceType: 'manual_research',
    sourceUrls,
    collectedAt: null,
    publicationAllowed: false,
  };
}

function shell(recordType: string, seedId: string, review: ReviewState, sourceUrls: string[] = []): ResearchRecord {
  return {
    formatVersion: EXPANSION_RESEARCH_FORMAT,
    recordType,
    seedId,
    researchOnly: true,
    publicationStatus: 'not_promoted',
    verificationStatus: 'not_verified',
    approvalStatus: 'not_approved',
    timezone: null,
    timezoneStatus: 'unknown',
    provenance: provenance(sourceUrls),
    review,
  };
}

function evidenceState(value: unknown): EvidenceState {
  if (value === true) return 'claimed_without_evidence';
  if (value === false) return 'explicitly_unverified';
  return 'unknown';
}

function isGenericConcept(name: string): boolean {
  const normalized = normalizeName(name);
  return (
    normalized === 'surf lesson' ||
    normalized === 'surf lessons' ||
    normalized === 'cooking class' ||
    /\bcooking class\b/.test(normalized) ||
    /\bsurf lessons?\b/.test(normalized)
  );
}

function validUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function readUrls(value: unknown): { urls: string[]; rejected: string[] } {
  if (value == null) return { urls: [], rejected: [] };
  if (!Array.isArray(value)) return { urls: [], rejected: [] };
  const urls: string[] = [];
  const rejected: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.trim() === '') continue;
    if (validUrl(entry.trim())) urls.push(entry.trim());
    else rejected.push(entry);
  }
  return { urls, rejected };
}

function normalizePrice(price: unknown, basis: unknown): { price: NormalizedPrice; flags: string[] } {
  const flags: string[] = [];
  const priceOut: NormalizedPrice = {
    amount: null,
    currency: null,
    basis: typeof basis === 'string' && basis.trim() !== '' ? basis.trim() : null,
    occupancy: null,
    taxIncluded: null,
    quote: false,
  };
  if (price == null) {
    if (priceOut.basis) flags.push('price_basis_without_amount');
    return { price: priceOut, flags };
  }
  if (typeof price === 'number') {
    flags.push('price_missing_currency');
    return { price: priceOut, flags };
  }
  if (!isRecord(price)) {
    flags.push('price_unusable');
    return { price: priceOut, flags };
  }
  if (typeof price.amount === 'number' && Number.isFinite(price.amount)) {
    priceOut.amount = price.amount;
  }
  if (typeof price.currency === 'string' && /^[A-Za-z]{3}$/.test(price.currency)) {
    priceOut.currency = price.currency.toUpperCase();
  } else if (price.currency != null || priceOut.amount != null) {
    flags.push('price_missing_currency');
    priceOut.amount = null;
  }
  if (priceOut.amount == null) flags.push('price_amount_unknown');
  return { price: priceOut, flags };
}

function catalogBlockers(input: {
  seedId: string;
  destinationId: string;
  name: string;
  slug: string | null;
  category: PlaceCategory | null;
}): string[] {
  if (!input.category || !input.slug) {
    return ['category_not_in_catalog_contract'];
  }
  const probed = validateCatalogImport({
    formatVersion: CATALOG_IMPORT_FORMAT,
    places: [
      {
        externalKey: input.seedId,
        destinationSlug: input.destinationId,
        category: input.category,
        subcategory: 'general',
        slug: input.slug,
        nameEn: input.name,
        updateIfExists: false,
      },
    ],
  });
  if (probed.ok) return [];
  return probed.errors.map((error) => `${error.path}: ${error.message}`);
}

function emptyPreview(errors: Issue[], fileFlags: string[], sourceSha256: string | null): DryRunPreview {
  return {
    formatVersion: EXPANSION_RESEARCH_FORMAT,
    catalogImportFormat: CATALOG_IMPORT_FORMAT,
    applyAuthorized: false,
    sourceSha256,
    fileFlags,
    errors,
    counts: {
      records: 0,
      proposedCreate: 0,
      proposedUpdate: 0,
      skip: 0,
      conflict: 0,
      duplicate: 0,
      invalid: 0,
      quarantine: 0,
      review: 0,
      applicable: 0,
      proposedIdentityLinks: 0,
    },
    quarantine: [],
    invalid: [],
    genericConcepts: [],
    airports: [],
    corridors: REQUIRED_CORRIDORS.map((corridor) => ({ ...corridor, present: false })),
    categoryGaps: [],
    baliSeedLeads: [],
    rows: [],
  };
}

function matchIdentity(
  seedId: string,
  destinationId: string,
  normalized: string,
  officialUrl: string | null,
  supplierKey: string | null,
  seedManualPrice: unknown,
  index: readonly IdentityRecord[],
): IdentityMatch {
  const flags: string[] = [];
  const keyHits = index.filter((row) => row.externalKeys.includes(seedId));
  const protectedFrom = (rows: readonly IdentityRecord[]) =>
    rows.flatMap((row) => {
      if (!row.protectedManualPrice || seedManualPrice != null) return [];
      return [
        {
          helmId: row.helmId,
          field: 'manualPrice' as const,
          reason: 'null_seed_cannot_clear_approved_value' as const,
          retained: row.protectedManualPrice,
        },
      ];
    });

  if (keyHits.length > 1) {
    return {
      kind: 'conflict',
      links: keyHits.map((row) => ({
        helmId: row.helmId,
        method: 'helm_or_approved_key' as const,
        reviewRequired: true,
        sameDestination: row.destinationId === destinationId,
      })),
      protectedFields: protectedFrom(keyHits),
      flags: ['ambiguous_key_match'],
    };
  }
  const keyHit = keyHits[0];
  if (keyHit) {
    const nameMismatch = normalized !== '' && keyHit.normalizedName !== normalized;
    const destinationMismatch = keyHit.destinationId !== destinationId;
    const conflict = nameMismatch || destinationMismatch;
    const flags: string[] = [];
    if (nameMismatch) flags.push('name_mismatch_on_key');
    if (destinationMismatch) flags.push('key_destination_mismatch');
    return {
      kind: conflict ? 'conflict' : 'linked',
      links: [
        {
          helmId: keyHit.helmId,
          method: 'helm_or_approved_key',
          reviewRequired: conflict,
          sameDestination: !destinationMismatch,
        },
      ],
      protectedFields: protectedFrom([keyHit]),
      flags,
    };
  }

  const verifiedHits = index.filter((row) => {
    if (row.destinationId !== destinationId) return false;
    if (row.linkClass !== 'verified_supplier' && row.linkClass !== 'official_identity') return false;
    const supplierMatch = supplierKey != null && row.supplierKey != null && row.supplierKey === supplierKey;
    const urlMatch =
      officialUrl != null &&
      row.officialUrl != null &&
      normalizeUrl(row.officialUrl) === normalizeUrl(officialUrl);
    return supplierMatch || urlMatch;
  });
  if (verifiedHits.length > 1) {
    return {
      kind: 'conflict',
      links: verifiedHits.map((row) => ({
        helmId: row.helmId,
        method: 'verified_supplier_or_official' as const,
        reviewRequired: true,
        sameDestination: true,
      })),
      protectedFields: protectedFrom(verifiedHits),
      flags: ['ambiguous_official_match'],
    };
  }
  const verifiedHit = verifiedHits[0];
  if (verifiedHit) {
    return {
      kind: 'linked',
      links: [
        {
          helmId: verifiedHit.helmId,
          method: 'verified_supplier_or_official',
          reviewRequired: false,
          sameDestination: true,
        },
      ],
      protectedFields: protectedFrom([verifiedHit]),
      flags: [],
    };
  }

  const nameHits = index.filter(
    (row) => row.destinationId === destinationId && normalized !== '' && row.normalizedName === normalized,
  );
  const otherDestinationHits = index.filter(
    (row) => row.destinationId !== destinationId && normalized !== '' && row.normalizedName === normalized,
  );
  if (otherDestinationHits.length > 0) {
    flags.push('same_name_different_destination');
  }
  if (nameHits.length > 1) {
    return {
      kind: 'duplicate_suggestion',
      links: nameHits.map((row) => ({
        helmId: row.helmId,
        method: 'candidate_suggestion' as const,
        reviewRequired: true,
        sameDestination: true,
      })),
      protectedFields: protectedFrom(nameHits),
      flags: [...flags, 'ambiguous_name_match'],
    };
  }
  const nameHit = nameHits[0];
  if (nameHit) {
    const urlConflict =
      officialUrl != null &&
      nameHit.officialUrl != null &&
      normalizeUrl(nameHit.officialUrl) !== normalizeUrl(officialUrl);
    return {
      kind: 'suggestion',
      links: [
        {
          helmId: nameHit.helmId,
          method: 'candidate_suggestion',
          reviewRequired: true,
          sameDestination: true,
        },
      ],
      protectedFields: protectedFrom([nameHit]),
      flags: urlConflict ? [...flags, 'official_url_conflict'] : flags,
    };
  }
  return { kind: 'none', links: [], protectedFields: [], flags };
}

function applyMatch(review: ReviewState, match: IdentityMatch, generic: boolean, substantiveUpdate: boolean): void {
  review.flags.push(...match.flags);
  review.identityLinks = match.links;
  review.protectedFields = match.protectedFields;
  if (generic) {
    review.inventoryAction = 'not_inventory';
    review.disposition = 'review';
    review.blockers.push('generic_concept_needs_operator');
    return;
  }
  if (match.kind === 'conflict') {
    review.inventoryAction = 'conflict';
    review.disposition = 'review';
    return;
  }
  if (match.kind === 'duplicate_suggestion') {
    review.inventoryAction = 'duplicate';
    review.disposition = 'review';
    return;
  }
  if (match.kind === 'suggestion') {
    review.inventoryAction = 'skip';
    review.disposition = 'review';
    review.blockers.push('fuzzy_suggestion_requires_review');
    return;
  }
  if (match.kind === 'linked') {
    review.inventoryAction = substantiveUpdate ? 'proposed_update' : 'skip';
    review.disposition = 'review';
    return;
  }
  review.inventoryAction = 'proposed_create';
  review.disposition = 'review';
}

function finishBlockers(review: ReviewState, extra: string[]): void {
  review.blockers.push(...extra);
  review.blockers.push('research_not_publishable');
  review.applicable = false;
  if (review.disposition !== 'quarantine' && review.disposition !== 'invalid') {
    review.disposition = 'review';
  }
}

type Endpoint =
  | { type: 'airport'; code: string; destinationId: string }
  | { type: 'area'; name: string; destinationId: string }
  | { type: 'destination'; destinationId: string }
  | { type: 'ambiguous'; raw: string }
  | { type: 'unresolved'; raw: string };

function resolveEndpoint(
  raw: string,
  routeDestinationId: string | null,
  destinations: Map<string, DestinationFact>,
): Endpoint {
  const token = raw.normalize('NFKC').trim();
  const upper = token.toUpperCase();
  if (/^[A-Z]{3}$/.test(upper)) {
    if (routeDestinationId) {
      const owner = destinations.get(routeDestinationId);
      if (owner?.airportCodes.includes(upper)) {
        return { type: 'airport', code: upper, destinationId: routeDestinationId };
      }
    }
    const owners = [...destinations.values()].filter((destination) =>
      destination.airportCodes.includes(upper),
    );
    if (owners.length === 1 && owners[0]) {
      return { type: 'airport', code: upper, destinationId: owners[0].id };
    }
    if (owners.length > 1) return { type: 'ambiguous', raw: token };
  }
  if (routeDestinationId) {
    const destination = destinations.get(routeDestinationId);
    const area = destination?.areas.find(
      (candidate) => normalizeName(candidate) === normalizeName(token),
    );
    if (area && destination) return { type: 'area', name: area, destinationId: destination.id };
  }
  const asDestination = destinations.get(token.toLowerCase());
  if (asDestination) return { type: 'destination', destinationId: asDestination.id };
  return { type: 'unresolved', raw: token };
}

function buildPreview(
  records: ResearchRecord[],
  errors: Issue[],
  fileFlags: string[],
  sourceSha256: string | null,
  destinations: Map<string, DestinationFact>,
): DryRunPreview {
  const preview = emptyPreview(errors, fileFlags, sourceSha256);
  preview.counts.records = records.length;
  const placeCategories = new Map<string, Map<string, number>>();
  const experienceCategories = new Map<string, Map<string, number>>();
  const bali = ['uluwatu', 'canggu', 'ubud', 'seminyak'];
  const baliCounts = new Map(
    bali.map((id) => [id, { accommodationRows: 0, villaLeads: 0, unclassifiedAccommodation: 0 }]),
  );

  for (const record of records) {
    const action = record.review.inventoryAction;
    if (action === 'proposed_create') preview.counts.proposedCreate += 1;
    if (action === 'proposed_update') preview.counts.proposedUpdate += 1;
    if (action === 'skip') preview.counts.skip += 1;
    if (action === 'conflict') preview.counts.conflict += 1;
    if (action === 'duplicate') preview.counts.duplicate += 1;
    if (record.review.disposition === 'invalid') {
      preview.counts.invalid += 1;
      preview.invalid.push(record.seedId);
    }
    if (record.review.disposition === 'quarantine') {
      preview.counts.quarantine += 1;
      preview.quarantine.push(record.seedId);
    }
    if (record.review.disposition === 'review') preview.counts.review += 1;
    if (record.review.applicable) preview.counts.applicable += 1;
    preview.counts.proposedIdentityLinks += record.review.identityLinks.length;
    if (record.review.flags.includes('generic_concept')) preview.genericConcepts.push(record.seedId);
    preview.rows.push({
      seedId: record.seedId,
      recordType: record.recordType,
      disposition: record.review.disposition,
      inventoryAction: record.review.inventoryAction,
      applicable: record.review.applicable,
      flags: record.review.flags,
      blockers: record.review.blockers,
      identityLinks: record.review.identityLinks,
      protectedFields: record.review.protectedFields,
    });

    if (record.recordType === 'place_candidate' && typeof record.destinationId === 'string') {
      const categories = Array.isArray(record.categories) ? record.categories : [];
      const bucket = placeCategories.get(record.destinationId) ?? new Map<string, number>();
      for (const category of categories) {
        if (typeof category !== 'string') continue;
        bucket.set(category, (bucket.get(category) ?? 0) + 1);
      }
      placeCategories.set(record.destinationId, bucket);
      const baliRow = baliCounts.get(record.destinationId);
      if (baliRow && categories.includes('accommodation')) {
        baliRow.accommodationRows += 1;
        if (categories.includes('villa_candidate')) baliRow.villaLeads += 1;
        else baliRow.unclassifiedAccommodation += 1;
      }
    }
    if (record.recordType === 'experience_concept' && typeof record.destinationId === 'string') {
      const bucket = experienceCategories.get(record.destinationId) ?? new Map<string, number>();
      const category = typeof record.category === 'string' ? record.category : '';
      if (category) bucket.set(category, (bucket.get(category) ?? 0) + 1);
      experienceCategories.set(record.destinationId, bucket);
    }
  }

  preview.quarantine.sort();
  preview.invalid.sort();
  preview.genericConcepts.sort();

  for (const [destinationId, codes] of Object.entries(REQUIRED_AIRPORTS)) {
    const destination = destinations.get(destinationId);
    for (const code of codes) {
      preview.airports.push({
        destinationId,
        code,
        present: destination?.airportCodes.includes(code) ?? false,
      });
    }
  }

  preview.corridors = REQUIRED_CORRIDORS.map((corridor) => ({
    ...corridor,
    present: records.some(
      (record) =>
        record.recordType === 'route_candidate' &&
        record.originDestinationId === corridor.from &&
        record.destinationDestinationId === corridor.to &&
        record.mode === corridor.mode &&
        record.review.disposition !== 'invalid',
    ),
  }));

  for (const destinationId of destinations.keys()) {
    const placeBucket = placeCategories.get(destinationId) ?? new Map<string, number>();
    for (const category of REQUESTED_PLACE_CATEGORIES) {
      if ((placeBucket.get(category) ?? 0) === 0) {
        preview.categoryGaps.push({ destinationId, category, section: 'places' });
      }
    }
    const experienceBucket = experienceCategories.get(destinationId) ?? new Map<string, number>();
    for (const category of REQUESTED_EXPERIENCE_CATEGORIES) {
      if ((experienceBucket.get(category) ?? 0) === 0) {
        preview.categoryGaps.push({ destinationId, category, section: 'experiences' });
      }
    }
  }

  preview.baliSeedLeads = bali.map((destinationId) => {
    const row = baliCounts.get(destinationId);
    return {
      destinationId,
      accommodationRows: row?.accommodationRows ?? 0,
      villaLeads: row?.villaLeads ?? 0,
      unclassifiedAccommodation: row?.unclassifiedAccommodation ?? 0,
      verifiedExactUnits: 0 as const,
    };
  });
  return preview;
}

export function adaptExpansionResearchSeed(input: unknown, options: AdaptOptions = {}): AdaptationResult {
  const sourceSha256 = options.sourceSha256 ?? null;
  const identityIndex = options.identityIndex ?? [];
  const errors: Issue[] = [];
  const fileFlags: string[] = ['apply_not_authorized', 'research_separated_from_inventory'];

  if (!isRecord(input)) {
    errors.push({ path: '(root)', message: 'Seed must be a JSON object.' });
    return {
      ok: false,
      formatVersion: EXPANSION_RESEARCH_FORMAT,
      errors,
      fileFlags,
      sourceSha256,
      records: [],
      preview: emptyPreview(errors, fileFlags, sourceSha256),
    };
  }

  if (input.schema_version !== EXPANSION_SEED_SCHEMA) {
    errors.push({
      path: 'schema_version',
      message: `Expected ${EXPANSION_SEED_SCHEMA}.`,
    });
    return {
      ok: false,
      formatVersion: EXPANSION_RESEARCH_FORMAT,
      errors,
      fileFlags,
      sourceSha256,
      records: [],
      preview: emptyPreview(errors, fileFlags, sourceSha256),
    };
  }

  for (const section of REQUIRED_SECTIONS) {
    if (!(section in input)) {
      errors.push({ path: section, message: 'Required section is missing.' });
    }
  }

  if (input.publication_allowed !== false) {
    fileFlags.push('publication_allowed_forced_false');
    errors.push({
      path: 'publication_allowed',
      message: 'Seed publication was not false. Research output stays unpublished.',
    });
  }

  const destinations = new Map<string, DestinationFact>();
  const records: ResearchRecord[] = [];

  const destinationRows = Array.isArray(input.destinations) ? input.destinations : [];
  if (!Array.isArray(input.destinations)) {
    errors.push({ path: 'destinations', message: 'Destinations must be an array.' });
  }
  for (const [index, row] of destinationRows.entries()) {
    if (!isRecord(row) || typeof row.id !== 'string' || row.id.trim() === '') {
      records.push(
        shell('destination', `destinations.${index}`, baseReview('invalid', 'not_inventory', ['invalid_destination'])),
      );
      continue;
    }
    const id = row.id.trim();
    if (destinations.has(id)) {
      records.push(
        shell('destination', id, baseReview('invalid', 'not_inventory', ['duplicate_seed_id'])),
      );
      continue;
    }
    const airportCodes = Array.isArray(row.airport_codes)
      ? row.airport_codes.filter((code): code is string => typeof code === 'string' && /^[A-Za-z]{3}$/.test(code)).map((code) => code.toUpperCase())
      : [];
    const areas = Array.isArray(row.areas)
      ? row.areas.filter((area): area is string => typeof area === 'string' && area.trim() !== '')
      : [];
    const fact: DestinationFact = {
      id,
      name: typeof row.name === 'string' ? row.name : id,
      countryCode: typeof row.country === 'string' ? row.country : '',
      region: typeof row.region === 'string' ? row.region : null,
      airportCodes,
      areas,
      mode: typeof row.mode === 'string' ? row.mode : null,
    };
    destinations.set(id, fact);
    const flags: string[] = [];
    if (!/^[A-Z]{2}$/.test(fact.countryCode)) flags.push('country_code_invalid');
    if (fact.region && !destinations.has(fact.region.toLowerCase()) && fact.region !== 'Bali') {
      flags.push('region_not_a_seed_destination');
    }
    if (fact.region === 'Bali') flags.push('parent_region_not_a_destination_row');
    const review = baseReview(flags.includes('country_code_invalid') ? 'invalid' : 'review', 'not_inventory', flags, [
      'destination_not_in_catalog_contract',
      'helm_geo_not_checked',
    ]);
    finishBlockers(review, []);
    records.push({
      ...shell('destination', id, review),
      name: fact.name,
      countryCode: fact.countryCode || null,
      region: fact.region,
      airportCodes: fact.airportCodes,
      areas: fact.areas,
      mergeMode: fact.mode,
    });
  }

  const placeRows = Array.isArray(input.places) ? input.places : [];
  if (!Array.isArray(input.places)) {
    errors.push({ path: 'places', message: 'Places must be an array.' });
  }
  const placeIds = new Set<string>();
  const placesByName = new Map<string, string[]>();
  type PendingPlace = {
    record: ResearchRecord;
    normalized: string;
    destinationId: string;
    officialUrl: string | null;
    supplierKey: string | null;
    generic: boolean;
    substantiveUpdate: boolean;
    seedManualPrice: unknown;
    eligibleForMatch: boolean;
  };
  const pendingPlaces: PendingPlace[] = [];

  for (const [index, row] of placeRows.entries()) {
    if (!isRecord(row)) {
      records.push(shell('place_candidate', `places.${index}`, baseReview('invalid', 'not_inventory', ['invalid_place'])));
      continue;
    }
    const seedId = typeof row.id === 'string' ? row.id.trim() : '';
    if (!seedId) {
      records.push(shell('place_candidate', `places.${index}`, baseReview('invalid', 'not_inventory', ['missing_seed_id'])));
      continue;
    }
    if (placeIds.has(seedId)) {
      const existing = pendingPlaces.find((pending) => pending.record.seedId === seedId);
      if (existing) {
        existing.eligibleForMatch = false;
        existing.record.review.disposition = 'invalid';
        existing.record.review.inventoryAction = 'not_inventory';
        existing.record.review.flags.push('duplicate_seed_id');
      }
      records.push(shell('place_candidate', seedId, baseReview('invalid', 'not_inventory', ['duplicate_seed_id'])));
      continue;
    }
    placeIds.add(seedId);
    const destinationId = typeof row.destination_id === 'string' ? row.destination_id.trim() : '';
    const rawName = asString(row.name);
    const name = rawName?.trim() ?? '';
    const categories = Array.isArray(row.categories)
      ? row.categories.filter((category): category is string => typeof category === 'string' && category.trim() !== '')
      : [];
    const flags: string[] = [];
    const blockers: string[] = [];
    if (!name) {
      const review = baseReview('quarantine', 'not_inventory', ['blank_name'], ['blank_name']);
      finishBlockers(review, blockers);
      records.push({
        ...shell('place_candidate', seedId, review),
        destinationId: destinationId || null,
        name: null,
        aliases: [],
        categories,
      });
      continue;
    }
    if (!destinationId || !destinations.has(destinationId)) {
      const review = baseReview('invalid', 'not_inventory', ['unknown_destination']);
      finishBlockers(review, []);
      records.push({
        ...shell('place_candidate', seedId, review),
        destinationId: destinationId || null,
        name,
        aliases: [],
        categories,
      });
      continue;
    }
    const prefix = `${destinationId}--`;
    if (!seedId.startsWith(prefix)) {
      const review = baseReview('invalid', 'not_inventory', ['seed_id_destination_mismatch']);
      finishBlockers(review, []);
      records.push({
        ...shell('place_candidate', seedId, review),
        destinationId,
        name,
        aliases: [],
        categories,
      });
      continue;
    }
    const seedSlug = seedId.slice(prefix.length);
    const aliases: ResearchAlias[] = seedSlug
      ? [{ value: seedSlug, kind: 'seed_slug', verified: false }]
      : [];
    if (!seedSlug) flags.push('empty_seed_slug');

    const direct = categories.filter((category): category is PlaceCategory => isPlaceCategory(category));
    const primaryCategory = direct.length === 1 ? direct[0] ?? null : null;
    if (direct.length === 0) flags.push('unmapped_place_category');
    if (direct.length > 1) flags.push('ambiguous_place_category');
    if (categories.includes('dining')) flags.push('dining_subtype_unknown');
    if (categories.includes('villa_candidate')) flags.push('villa_candidate_not_an_exact_unit');

    const promotedStatus = typeof row.status === 'string' && PROMOTED_STATUSES.has(row.status);
    if (promotedStatus) flags.push('seed_promoted_status_downgraded');
    if (row.publish === true) flags.push('seed_publish_true_ignored');
    const qualityGate = typeof row.quality_gate === 'string' ? row.quality_gate : null;
    if (qualityGate && PROMOTED_STATUSES.has(qualityGate)) flags.push('quality_gate_downgraded');

    const privatePool = evidenceState(row.private_pool_verified);
    const exactUnit = evidenceState(row.exact_unit_verified);
    const serpapi = evidenceState(row.serpapi_verified);
    if (privatePool === 'claimed_without_evidence') flags.push('private_pool_claim_without_evidence');
    if (exactUnit === 'claimed_without_evidence') flags.push('exact_unit_claim_without_evidence');
    if (privatePool !== 'unknown' || categories.includes('villa_candidate')) {
      flags.push('private_pool_not_verified');
    }

    const { urls, rejected } = readUrls(row.source_urls);
    if (rejected.length > 0) flags.push('invalid_source_url');
    const { price, flags: priceFlags } = normalizePrice(row.price, row.price_basis);
    flags.push(...priceFlags);
    if (row.manual_price_override != null) flags.push('seed_manual_override_present');

    const rating =
      typeof row.rating === 'number'
        ? { value: row.rating, scale: null as null, reviewCount: typeof row.review_count === 'number' ? row.review_count : null }
        : null;
    if (row.rating != null && typeof row.rating !== 'number') flags.push('rating_unusable');
    if (rating) flags.push('rating_scale_unknown');

    let coordinates: { latitude: number; longitude: number } | null = null;
    if (row.coordinates != null) {
      if (
        isRecord(row.coordinates) &&
        typeof row.coordinates.latitude === 'number' &&
        typeof row.coordinates.longitude === 'number' &&
        row.coordinates.latitude >= -90 &&
        row.coordinates.latitude <= 90 &&
        row.coordinates.longitude >= -180 &&
        row.coordinates.longitude <= 180
      ) {
        coordinates = {
          latitude: row.coordinates.latitude,
          longitude: row.coordinates.longitude,
        };
        flags.push('coordinates_unverified');
      } else {
        flags.push('coordinates_invalid');
      }
    }

    if (row.opening_hours != null) flags.push('opening_hours_not_scheduled');
    const verificationDate =
      typeof row.verification_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.verification_date)
        ? row.verification_date
        : null;
    if (row.verification_date != null && verificationDate == null) flags.push('verification_date_invalid');

    const generic = isGenericConcept(name);
    if (generic) flags.push('generic_concept');
    const normalized = normalizeName(name);
    const list = placesByName.get(normalized) ?? [];
    list.push(`${destinationId}|${seedId}`);
    placesByName.set(normalized, list);

    const contractErrors = catalogBlockers({
      seedId,
      destinationId,
      name,
      slug: seedSlug || null,
      category: primaryCategory,
    });
    blockers.push(...contractErrors);
    blockers.push('helm_geo_not_checked');
    if (urls.length === 0) blockers.push('no_source_urls');
    if (!rating) blockers.push('rating_unknown');
    if (!coordinates) blockers.push('coordinates_unknown');

    const substantiveUpdate = urls.length > 0 || rating != null || coordinates != null || price.amount != null;
    const review = baseReview('review', 'proposed_create', flags, blockers);
    const record: ResearchRecord = {
      ...shell('place_candidate', seedId, review, urls),
      destinationId,
      name,
      normalizedName: normalized,
      aliases,
      categories,
      primaryCategory,
      catalogSubcategory: null,
      candidateKind: typeof row.candidate_kind === 'string' ? row.candidate_kind : null,
      status: 'research_required',
      qualityGate: 'pending',
      privatePool,
      exactUnit,
      serpapi,
      price,
      targetPriceBand: row.target_price_band ?? null,
      manualPriceOverride: null,
      unverifiedSeedOverride: row.manual_price_override ?? null,
      rating,
      coordinates,
      openingHours: null,
      verificationDate,
    };
    pendingPlaces.push({
      record,
      normalized,
      destinationId,
      officialUrl: urls[0] ?? null,
      supplierKey: typeof row.supplier_key === 'string' ? row.supplier_key : null,
      generic,
      substantiveUpdate,
      seedManualPrice: row.manual_price_override ?? null,
      eligibleForMatch: true,
    });
  }

  for (const pending of pendingPlaces) {
    const sameName = placesByName.get(pending.normalized) ?? [];
    const destinationsForName = new Set(sameName.map((entry) => entry.split('|')[0]).filter((value): value is string => Boolean(value)));
    if (destinationsForName.size > 1) pending.record.review.flags.push('same_name_different_destination');
    const inDestination = sameName.filter((entry) => entry.startsWith(`${pending.destinationId}|`));
    if (inDestination.length > 1) pending.record.review.flags.push('duplicate_name_in_destination');
    if (pending.eligibleForMatch) {
      const match = matchIdentity(
        pending.record.seedId,
        pending.destinationId,
        pending.normalized,
        pending.officialUrl,
        pending.supplierKey,
        pending.seedManualPrice,
        identityIndex,
      );
      applyMatch(pending.record.review, match, pending.generic, pending.substantiveUpdate);
    }
    if (
      inDestination.length > 1 &&
      pending.record.review.inventoryAction === 'proposed_create'
    ) {
      pending.record.review.inventoryAction = 'duplicate';
    }
    finishBlockers(pending.record.review, []);
    records.push(pending.record);
  }

  const transferRows = Array.isArray(input.transfers) ? input.transfers : [];
  if (!Array.isArray(input.transfers)) {
    errors.push({ path: 'transfers', message: 'Transfers must be an array.' });
  }
  for (const [index, row] of transferRows.entries()) {
    if (!isRecord(row)) {
      records.push(shell('route_candidate', `transfers.${index}`, baseReview('invalid', 'not_inventory', ['invalid_route'])));
      continue;
    }
    const originRaw = typeof row.origin === 'string' ? row.origin : '';
    const destinationRaw = typeof row.destination === 'string' ? row.destination : '';
    const routeDestinationId = typeof row.destination_id === 'string' ? row.destination_id : null;
    const mode = typeof row.mode === 'string' ? row.mode : '';
    const flags: string[] = [];
    const origin = resolveEndpoint(originRaw, routeDestinationId, destinations);
    const destination = resolveEndpoint(destinationRaw, routeDestinationId, destinations);
    const unresolved = origin.type === 'unresolved' || origin.type === 'ambiguous' || destination.type === 'unresolved' || destination.type === 'ambiguous';
    if (!ROUTE_MODES.has(mode)) flags.push('unknown_route_mode');
    if (unresolved) flags.push('unresolved_endpoint');
    const { price, flags: priceFlags } = normalizePrice(row.price, null);
    flags.push(...priceFlags);
    const originDestinationId = origin.type === 'destination' ? origin.destinationId : origin.type === 'airport' || origin.type === 'area' ? origin.destinationId : null;
    const destinationDestinationId =
      destination.type === 'destination'
        ? destination.destinationId
        : destination.type === 'airport' || destination.type === 'area'
          ? destination.destinationId
          : null;
    const disposition: ReviewDisposition = unresolved || flags.includes('unknown_route_mode') ? 'invalid' : 'review';
    const review = baseReview(disposition, 'not_inventory', flags, ['route_not_priced', 'research_route_not_inventory']);
    finishBlockers(review, []);
    const seedId = `${originRaw}->${destinationRaw}:${mode || 'unknown'}:${routeDestinationId ?? 'intercity'}:${index}`;
    records.push({
      ...shell('route_candidate', seedId, review),
      origin: originRaw,
      destination: destinationRaw,
      originEndpoint: origin,
      destinationEndpoint: destination,
      originDestinationId,
      destinationDestinationId,
      routeDestinationId,
      mode: mode || null,
      direction: 'forward',
      reverseSynthesized: false,
      price,
      status: 'research_required',
    });
  }

  const itineraryRows = Array.isArray(input.itineraries) ? input.itineraries : [];
  if (!Array.isArray(input.itineraries)) {
    errors.push({ path: 'itineraries', message: 'Itineraries must be an array.' });
  }
  for (const [index, row] of itineraryRows.entries()) {
    if (!isRecord(row) || typeof row.destination_id !== 'string') {
      records.push(shell('itinerary_skeleton', `itineraries.${index}`, baseReview('invalid', 'not_inventory', ['invalid_itinerary'])));
      continue;
    }
    const destinationId = row.destination_id;
    const flags: string[] = [];
    const daysIn = Array.isArray(row.days) ? row.days : [];
    const days = daysIn.map((day, dayIndex) => {
      const dayRow = isRecord(day) ? day : {};
      const ids = Array.isArray(dayRow.ordered_candidate_ids)
        ? dayRow.ordered_candidate_ids.filter((id): id is string => typeof id === 'string')
        : [];
      const unresolvedSeedIds = ids.filter((id) => !placeIds.has(id));
      if (unresolvedSeedIds.length > 0) flags.push('unresolved_itinerary_reference');
      if (dayRow.timing !== 'resolve_locally') flags.push('timing_not_locally_resolved');
      if (dayRow.alternatives_required !== true) flags.push('alternatives_not_marked');
      return {
        day: typeof dayRow.day === 'number' ? dayRow.day : dayIndex + 1,
        candidateSeedIds: ids,
        unresolvedSeedIds,
        timing: typeof dayRow.timing === 'string' ? dayRow.timing : null,
        alternativesRequired: dayRow.alternatives_required === true,
        schedule: null,
      };
    });
    if (!destinations.has(destinationId)) flags.push('unknown_destination');
    const disposition: ReviewDisposition = flags.includes('unresolved_itinerary_reference') || flags.includes('unknown_destination') ? 'invalid' : 'review';
    const review = baseReview(disposition, 'not_inventory', flags, ['itinerary_not_a_schedule']);
    finishBlockers(review, []);
    records.push({
      ...shell('itinerary_skeleton', `${destinationId}:3-day`, review),
      destinationId,
      status: 'draft',
      days,
    });
  }

  const experienceRows = Array.isArray(input.experience_research_queue) ? input.experience_research_queue : [];
  if (!Array.isArray(input.experience_research_queue)) {
    errors.push({ path: 'experience_research_queue', message: 'Experience queue must be an array.' });
  }
  for (const [index, row] of experienceRows.entries()) {
    if (!isRecord(row)) {
      records.push(shell('experience_concept', `experiences.${index}`, baseReview('invalid', 'not_inventory', ['invalid_experience'])));
      continue;
    }
    const concept = typeof row.concept === 'string' ? row.concept.trim() : '';
    const destinationId = typeof row.destination_id === 'string' ? row.destination_id : '';
    const category = typeof row.category === 'string' ? row.category : '';
    const flags = ['experience_concept_not_a_supplier'];
    if (!concept) flags.push('blank_concept');
    if (!destinations.has(destinationId)) flags.push('unknown_destination');
    const disposition: ReviewDisposition = !concept || !destinations.has(destinationId) ? 'invalid' : 'review';
    const review = baseReview(disposition, 'not_inventory', flags, ['concept_not_inventory']);
    finishBlockers(review, []);
    records.push({
      ...shell(
        'experience_concept',
        `${destinationId || 'unknown'}--concept--${slugify(concept) || 'blank'}--${index}`,
        review,
      ),
      destinationId: destinationId || null,
      category: category || null,
      concept: concept || null,
      operator: null,
      bookable: false,
      status: 'supplier_or_authority_resolution_required',
    });
  }

  const collectionRows = Array.isArray(input.collections) ? input.collections : [];
  if (!Array.isArray(input.collections)) {
    errors.push({ path: 'collections', message: 'Collections must be an array.' });
  }
  const collectionIds = new Set<string>();
  for (const [index, row] of collectionRows.entries()) {
    if (!isRecord(row) || typeof row.name !== 'string' || row.name.trim() === '') {
      records.push(shell('collection_concept', `collections.${index}`, baseReview('invalid', 'not_inventory', ['invalid_collection'])));
      continue;
    }
    const seedId = slugify(row.name) || `collection-${index}`;
    const flags = ['collection_rules_undefined'];
    if (collectionIds.has(seedId)) flags.push('duplicate_seed_id');
    collectionIds.add(seedId);
    const review = baseReview(flags.includes('duplicate_seed_id') ? 'invalid' : 'review', 'not_inventory', flags, [
      'membership_not_assigned',
    ]);
    finishBlockers(review, []);
    records.push({
      ...shell('collection_concept', seedId, review),
      name: row.name.trim(),
      rules: null,
      membership: [],
      status: 'rules_to_map',
    });
  }

  const neighborhoodRows = Array.isArray(input.neighborhood_research) ? input.neighborhood_research : [];
  if (!Array.isArray(input.neighborhood_research)) {
    errors.push({ path: 'neighborhood_research', message: 'Neighborhood research must be an array.' });
  }
  for (const [index, row] of neighborhoodRows.entries()) {
    if (!isRecord(row) || typeof row.name !== 'string' || typeof row.destination_id !== 'string') {
      records.push(shell('neighborhood', `neighborhoods.${index}`, baseReview('invalid', 'not_inventory', ['invalid_neighborhood'])));
      continue;
    }
    const flags = ['neighborhood_unscored'];
    if (!destinations.has(row.destination_id)) flags.push('unknown_destination');
    if (row.scores != null) flags.push('neighborhood_scores_unverified');
    const review = baseReview(flags.includes('unknown_destination') ? 'invalid' : 'review', 'not_inventory', flags, [
      'scores_not_assigned',
    ]);
    finishBlockers(review, []);
    records.push({
      ...shell('neighborhood', `${row.destination_id}--neighborhood--${slugify(row.name) || index}`, review),
      destinationId: row.destination_id,
      name: row.name,
      scores: null,
      scoreStatus: 'unscored',
      status: 'research_required',
    });
  }

  const villaTargets = isRecord(input.villa_targets) ? input.villa_targets : null;
  if (!villaTargets) {
    errors.push({ path: 'villa_targets', message: 'Villa targets must be an object.' });
  }
  for (const [destinationId, value] of Object.entries(villaTargets ?? {})) {
    const row = isRecord(value) ? value : {};
    const flags = ['target_not_inventory'];
    if (!destinations.has(destinationId)) flags.push('unknown_destination');
    const bands = Array.isArray(row.price_bands_usd)
      ? row.price_bands_usd.filter((band): band is number => typeof band === 'number')
      : [];
    const review = baseReview(flags.includes('unknown_destination') ? 'invalid' : 'review', 'not_inventory', flags, [
      'price_mix_not_assigned_to_units',
    ]);
    finishBlockers(review, []);
    records.push({
      ...shell('research_target', `${destinationId}:villa-target`, review),
      targetType: 'villa_private_pool_units',
      destinationId,
      requestedUnits: typeof row.private_pool_units === 'number' ? row.private_pool_units : null,
      priceBandsUsd: bands,
      verifiedUnitCount: 0,
      verificationRequired: true,
    });
  }

  const policy = isRecord(input.quality_policy) ? input.quality_policy : null;
  if (!policy) {
    errors.push({ path: 'quality_policy', message: 'Quality policy must be an object.' });
  } else {
    const review = baseReview('review', 'not_inventory', ['policy_not_a_catalog_record'], ['policy_not_inventory']);
    finishBlockers(review, []);
    records.push({
      ...shell('quality_policy', 'quality_policy', review),
      preferredRating:
        typeof policy.preferred_rating === 'string'
          ? policy.preferred_rating
          : '4.5/5 or 8.8/10 with meaningful recent reviews; editorial exceptions documented',
      rejectIf: Array.isArray(policy.reject_if) ? policy.reject_if.filter((item): item is string => typeof item === 'string') : [],
      requireCurrentSources: policy.require_current_sources === true,
      manualPriceOverridesProtected: policy.manual_price_overrides_protected === true,
      publicationAllowed: false,
    });
  }

  const preview = buildPreview(records, errors, fileFlags, sourceSha256, destinations);
  return {
    ok: errors.length === 0,
    formatVersion: EXPANSION_RESEARCH_FORMAT,
    errors,
    fileFlags,
    sourceSha256,
    records,
    preview,
  };
}
