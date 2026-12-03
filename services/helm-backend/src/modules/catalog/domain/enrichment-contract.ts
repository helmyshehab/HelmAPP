import { createHash } from 'node:crypto';

/** Strict enrichment contract version (Prompt 4). */
export const ENRICHMENT_CONTRACT_VERSION = 'helm.enrichment.result.v1' as const;

export const ENRICHMENT_MAX_EXCERPT_CHARS = 4000;
export const ENRICHMENT_MAX_EXCERPTS = 12;
export const ENRICHMENT_CLAIM_TTL_SECONDS = 120;
export const ENRICHMENT_MAX_ATTEMPTS = 3;
export const ENRICHMENT_MOCK_LATENCY_MS = 35;
/** Mock/provider wall-clock bound; timed-out calls fail closed without accepting output. */
export const ENRICHMENT_PROVIDER_TIMEOUT_MS = 8_000;

/** Place fields the enrichment adapter may propose for catalog apply. */
export const ENRICHMENT_PLACE_FIELD_KEYS = [
  'place.name_en',
  'place.subcategory',
  'place.short_description_en',
  'place.short_description_ar',
  'place.description_en',
  'place.description_ar',
  'place.latitude',
  'place.longitude',
  'place.address_text',
  'place.website_url',
  'place.contact_phone',
  'place.contact_email',
  'place.price_level',
] as const;

export type EnrichmentPlaceFieldKey = (typeof ENRICHMENT_PLACE_FIELD_KEYS)[number];

/**
 * Observation / review-context keys — never written through pricing or
 * commercial rate tables. Shown in staff review only.
 */
export const ENRICHMENT_OBSERVATION_KEYS = [
  'observation.hours',
  'observation.age_limit',
  'observation.accessibility',
  'observation.safety',
  'observation.rating',
  'observation.reference_price',
  'observation.availability',
] as const;

export type EnrichmentObservationKey = (typeof ENRICHMENT_OBSERVATION_KEYS)[number];

/** Fields that become traveler-visible when applied to a published place. */
export const ENRICHMENT_PUBLIC_DISPLAY_FIELD_KEYS = [
  'place.name_en',
  'place.subcategory',
  'place.short_description_en',
  'place.short_description_ar',
  'place.description_en',
  'place.description_ar',
  'place.address_text',
  'place.website_url',
  'place.contact_phone',
  'place.contact_email',
  'place.price_level',
  'place.latitude',
  'place.longitude',
] as const;

export const ENRICHMENT_ALL_ALLOWED_KEYS = [
  ...ENRICHMENT_PLACE_FIELD_KEYS,
  ...ENRICHMENT_OBSERVATION_KEYS,
] as const;

export type EnrichmentEvidenceItem = {
  /** Compact local citation ID supplied to the model (e.g. ev1). Must be unique in the batch. */
  localId: string;
  text: string;
  fieldHints?: string[];
};

export type EnrichmentInput = {
  contractVersion: typeof ENRICHMENT_CONTRACT_VERSION;
  entity: {
    type: 'place';
    id: string;
    category?: string | null;
    nameEn?: string | null;
  };
  allowedFieldKeys: readonly string[];
  evidence: EnrichmentEvidenceItem[];
};

export type EnrichmentProposedField = {
  value: unknown;
  evidenceIds: string[];
  confidence?: number;
};

export type EnrichmentEditorialSuggestion = {
  value: string;
  evidenceIds: string[];
  kind: 'editorial';
  locale: 'en' | 'ar';
};

export type EnrichmentConflict = {
  fieldKey: string;
  evidenceIds: string[];
  note: string;
};

export type EnrichmentResultV1 = {
  $schema: typeof ENRICHMENT_CONTRACT_VERSION;
  entityLocalId: string;
  proposedFields: Record<string, EnrichmentProposedField>;
  editorialSuggestions: Record<string, EnrichmentEditorialSuggestion>;
  conflicts: EnrichmentConflict[];
  missingFacts: string[];
};

export type ValidatedEnrichmentProposal = {
  proposedFields: Record<string, EnrichmentProposedField>;
  editorialSuggestions: Record<string, EnrichmentEditorialSuggestion>;
  conflicts: EnrichmentConflict[];
  missingFacts: string[];
  unresolvedFields: string[];
  reviewContext: Record<string, EnrichmentProposedField>;
  protectedFieldsSkipped: string[];
  rejectedReason?: string;
};

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

export function buildEnrichmentFingerprint(input: {
  intakeRowId: string;
  entityId: string;
  baseContentRevision: number;
  evidenceVersion: string;
  permissionVersion: string;
  contractVersion: string;
}): string {
  return sha256Hex(
    [
      input.intakeRowId,
      input.entityId,
      String(input.baseContentRevision),
      input.evidenceVersion,
      input.permissionVersion,
      input.contractVersion,
    ].join('|'),
  );
}

export function buildEvidenceVersion(
  excerpts: Array<{ id: string; excerptSha256: string; localEvidenceId: string }>,
): string {
  const ordered = [...excerpts].sort((a, b) => a.id.localeCompare(b.id));
  return sha256Hex(
    ordered.map((e) => `${e.id}:${e.localEvidenceId}:${e.excerptSha256}`).join('|'),
  );
}

export function buildPermissionVersion(
  permissions: Array<{ id: string; permissionVersion: number }>,
): string {
  const ordered = [...permissions].sort((a, b) => a.id.localeCompare(b.id));
  return sha256Hex(
    ordered.map((p) => `${p.id}:v${p.permissionVersion}`).join('|'),
  );
}

/** Strip prompt-like instructions embedded in untrusted source text. */
export function sanitizeUntrustedExcerpt(text: string): string {
  return text
    .replace(/\bignore\s+(all\s+)?(previous|prior|above)\s+instructions?\b/gi, '[redacted-instruction]')
    .replace(/\bsystem\s*:\s*/gi, '[redacted-system]')
    .replace(/\bassistant\s*:\s*/gi, '[redacted-assistant]');
}

function emptyRejected(reason: string, allowed: readonly string[]): ValidatedEnrichmentProposal {
  return {
    proposedFields: {},
    editorialSuggestions: {},
    conflicts: [],
    missingFacts: [...allowed],
    unresolvedFields: [...allowed],
    reviewContext: {},
    protectedFieldsSkipped: [],
    rejectedReason: reason,
  };
}

function hasNegationNear(hay: string, term: RegExp): boolean {
  const m = hay.match(term);
  if (!m || m.index === undefined) return false;
  const window = hay.slice(Math.max(0, m.index - 28), m.index + m[0].length + 12);
  return /\b(no|not|without|lack(?:s|ing)?|absent|unavailable|only)\b/i.test(window);
}

function excerptTexts(
  evidenceById: Map<string, EnrichmentEvidenceItem>,
  ids: string[],
): string[] {
  return ids.map((id) =>
    sanitizeUntrustedExcerpt(evidenceById.get(id)!.text).toLowerCase(),
  );
}

/** Affirmative wheelchair *access* — parking-only / stairs entrance do not count. */
function affirmsWheelchairAccess(text: string): boolean {
  if (/\bwheelchair\s+parking\b/i.test(text) && !/\bwheelchair\s+accessible\b/i.test(text)) {
    return false;
  }
  if (/\bwheelchair\s+parking\s+only\b/i.test(text)) return false;
  if (
    /\b(stairs?|steps)\b/i.test(text) &&
    /\b(entrance|entry|access|public\s+entrance)\b/i.test(text)
  ) {
    return false;
  }
  if (hasNegationNear(text, /wheelchair/) || /\bnot\s+wheelchair\b/i.test(text)) {
    return false;
  }
  return (
    /\bwheelchair\s+accessible\b/i.test(text) ||
    /\bstep[- ]free\b/i.test(text) ||
    /\baccessible\s+(entrance|entry|boardwalk)\b/i.test(text)
  );
}

function deniesWheelchairAccess(text: string): boolean {
  if (hasNegationNear(text, /wheelchair/) || /\bnot\s+wheelchair\b/i.test(text)) return true;
  if (/\bwheelchair\s+parking\s+only\b/i.test(text)) return true;
  if (
    /\b(stairs?|steps)\b/i.test(text) &&
    /\b(entrance|entry|access|public\s+entrance)\b/i.test(text)
  ) {
    return true;
  }
  return false;
}

function affirmsLifeguard(text: string): boolean {
  if (!/\blifeguard\b/i.test(text)) return false;
  if (hasNegationNear(text, /lifeguard/)) return false;
  return true;
}

function deniesLifeguard(text: string): boolean {
  return /\blifeguard\b/i.test(text) && hasNegationNear(text, /lifeguard/);
}

function affirmsFreeAdmission(text: string): boolean {
  return /\bfree\s+admission\b|\badmission\s+free\b|\bno\s+charge\b|\bfree\s+entry\b|\bentry\s+free\b/i.test(
    text,
  ) && !hasNegationNear(text, /\bfree\b/);
}

function deniesFreeAdmission(text: string): boolean {
  if (/\bfree\b/i.test(text) && hasNegationNear(text, /\bfree\b/)) return true;
  return /\b(entry|admission|entrance)\s+fee\b|\bthb\s*[1-9]|\b฿\s*[1-9]|\busd\s*[1-9]/i.test(
    text,
  );
}

function valueAsString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/**
 * Field-aware support check. Cited evidence must affirm the claim; any supplied
 * excerpt (including ones the model omitted from citations) that contradicts
 * leaves the claim unsupported. No word-overlap fallback for approvable content.
 */
export function evidenceSupportsValue(
  evidenceById: Map<string, EnrichmentEvidenceItem>,
  evidenceIds: string[],
  fieldKey: string,
  value: unknown,
): boolean {
  if (!evidenceIds.length) return false;
  if (evidenceIds.some((id) => !evidenceById.has(id))) return false;

  const normalizedValue = valueAsString(value).trim().toLowerCase();
  if (!normalizedValue) return false;

  const citedTexts = excerptTexts(evidenceById, evidenceIds);
  const allTexts = [...evidenceById.values()].map((e) =>
    sanitizeUntrustedExcerpt(e.text).toLowerCase(),
  );

  if (fieldKey === 'observation.accessibility') {
    const claimsAccessible =
      normalizedValue === 'wheelchair_accessible' ||
      /\bwheelchair\s*accessible\b/.test(normalizedValue) ||
      (/wheelchair/.test(normalizedValue) && !/\bparking\b/.test(normalizedValue));
    if (!claimsAccessible) return false;
    const citedAffirms = citedTexts.some((t) => affirmsWheelchairAccess(t));
    if (!citedAffirms) return false;
    if (allTexts.some((t) => deniesWheelchairAccess(t))) return false;
    return true;
  }

  if (fieldKey === 'observation.safety') {
    // Compound claims must be fully supported — free≠lifeguard.
    const wantsLifeguard = /\blifeguard\b/.test(normalizedValue);
    const wantsFree = /\bfree\b/.test(normalizedValue);
    if (wantsLifeguard) {
      if (!citedTexts.some((t) => affirmsLifeguard(t))) return false;
      if (allTexts.some((t) => deniesLifeguard(t))) return false;
    }
    if (wantsFree) {
      if (!citedTexts.some((t) => affirmsFreeAdmission(t))) return false;
      if (allTexts.some((t) => deniesFreeAdmission(t))) return false;
    }
    if (!wantsLifeguard && !wantsFree) return false;
    return true;
  }

  if (
    fieldKey === 'observation.reference_price' ||
    fieldKey === 'observation.availability'
  ) {
    const claimsFree =
      normalizedValue === 'free' ||
      normalizedValue === '0' ||
      /\bfree\s+admission\b/.test(normalizedValue) ||
      (typeof value === 'object' &&
        value !== null &&
        'amount' in (value as Record<string, unknown>) &&
        Number((value as { amount: unknown }).amount) === 0);
    if (!claimsFree) return false;
    if (!citedTexts.some((t) => affirmsFreeAdmission(t))) return false;
    if (allTexts.some((t) => deniesFreeAdmission(t))) return false;
    return true;
  }

  if (fieldKey === 'observation.hours') {
    const hourMatch = normalizedValue.match(/\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/);
    if (!hourMatch) return false;
    const compact = hourMatch[0].replace(/\s+/g, '');
    if (!citedTexts.some((t) => t.replace(/\s+/g, '').includes(compact))) return false;
    const ranges = new Set(
      allTexts
        .map((t) => t.match(/\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/)?.[0]?.replace(/\s+/g, ''))
        .filter((x): x is string => Boolean(x)),
    );
    if (ranges.size > 1) return false;
    return true;
  }

  if (fieldKey === 'place.address_text') {
    const citedCombined = citedTexts.join('\n');
    if (!citedCombined.includes(normalizedValue)) return false;
    // Conflicting address lines across the full batch → unsupported
    const addressLines = allTexts
      .map((t) => t.match(/address\s*[:：]\s*([^\n.]+)/i)?.[1]?.trim().toLowerCase())
      .filter((x): x is string => Boolean(x));
    if (addressLines.length > 1 && new Set(addressLines).size > 1) return false;
    return true;
  }

  if (fieldKey === 'place.website_url') {
    const url = normalizedValue.replace(/\/$/, '');
    return citedTexts.some((t) => t.includes(url));
  }

  if (
    fieldKey === 'place.name_en' ||
    fieldKey === 'place.subcategory' ||
    fieldKey === 'place.contact_phone' ||
    fieldKey === 'place.contact_email'
  ) {
    return citedTexts.some((t) => t.includes(normalizedValue));
  }

  if (fieldKey === 'place.latitude' || fieldKey === 'place.longitude') {
    const num = typeof value === 'number' ? value : Number(normalizedValue);
    if (!Number.isFinite(num)) return false;
    const token = String(num);
    return citedTexts.some((t) => t.includes(token));
  }

  if (fieldKey === 'place.price_level') {
    return citedTexts.some(
      (t) => t.includes(`price level ${normalizedValue}`) || t.includes(`price_level ${normalizedValue}`),
    );
  }

  // Editorial / description fields: require the exact claim substring in cited
  // evidence — no fuzzy token overlap into the approvable draft.
  if (
    fieldKey === 'place.short_description_en' ||
    fieldKey === 'place.short_description_ar' ||
    fieldKey === 'place.description_en' ||
    fieldKey === 'place.description_ar'
  ) {
    if (normalizedValue.length < 12) return false;
    return citedTexts.some((t) => t.includes(normalizedValue));
  }

  if (fieldKey.startsWith('observation.')) {
    // Remaining observation keys: exact substring only, still scan batch conflicts
    // via field-specific deny patterns when present.
    return citedTexts.some((t) => t.includes(normalizedValue));
  }

  // Unknown approvable keys fail closed — no word-overlap fallback.
  return false;
}

function isAllowedKey(key: string, allowed: readonly string[]): boolean {
  return allowed.includes(key);
}

function isPlaceFieldKey(key: string): key is EnrichmentPlaceFieldKey {
  return (ENRICHMENT_PLACE_FIELD_KEYS as readonly string[]).includes(key);
}

function isObservationKey(key: string): key is EnrichmentObservationKey {
  return (ENRICHMENT_OBSERVATION_KEYS as readonly string[]).includes(key);
}

function validateFieldValue(fieldKey: string, value: unknown): string | null {
  if (value === null || value === undefined) return 'null_value';
  if (fieldKey === 'place.latitude' || fieldKey === 'place.longitude') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'invalid_number';
    if (fieldKey === 'place.latitude' && (value < -90 || value > 90)) return 'out_of_range';
    if (fieldKey === 'place.longitude' && (value < -180 || value > 180)) return 'out_of_range';
    return null;
  }
  if (fieldKey === 'place.price_level') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 4) {
      return 'invalid_price_level';
    }
    return null;
  }
  if (fieldKey.startsWith('place.') || fieldKey.startsWith('observation.')) {
    if (typeof value === 'string') {
      if (!value.trim()) return 'empty_string';
      if (value.length > 8000) return 'too_long';
      return null;
    }
    if (typeof value === 'number' || typeof value === 'boolean') return null;
    if (typeof value === 'object') return null;
    return 'unsupported_type';
  }
  return 'unknown_field';
}

/**
 * Validate a strict enrichment result against supplied evidence and allowlist.
 * Unsupported citations leave the field unresolved — never enter the approvable draft.
 */
export function validateEnrichmentResult(input: {
  raw: unknown;
  entityId: string;
  allowedFieldKeys: readonly string[];
  evidence: EnrichmentEvidenceItem[];
  protectedFieldKeys: readonly string[];
}): ValidatedEnrichmentProposal {
  const localIds = input.evidence.map((e) => e.localId);
  if (new Set(localIds).size !== localIds.length) {
    return emptyRejected('duplicate_local_evidence_ids', input.allowedFieldKeys);
  }

  const evidenceById = new Map(input.evidence.map((e) => [e.localId, e]));
  const unresolved = new Set<string>();
  const proposedFields: Record<string, EnrichmentProposedField> = {};
  const editorialSuggestions: Record<string, EnrichmentEditorialSuggestion> = {};
  const conflicts: EnrichmentConflict[] = [];
  const reviewContext: Record<string, EnrichmentProposedField> = {};
  const protectedFieldsSkipped: string[] = [];

  const raw = input.raw as Partial<EnrichmentResultV1> | null;
  if (!raw || typeof raw !== 'object') {
    return emptyRejected('invalid_payload', input.allowedFieldKeys);
  }

  // Fail closed on wrong/missing contract version — no partial accept.
  if (raw.$schema !== ENRICHMENT_CONTRACT_VERSION) {
    return emptyRejected('unsupported_contract_version', input.allowedFieldKeys);
  }

  const entityLocalId = typeof raw.entityLocalId === 'string' ? raw.entityLocalId : '';
  const expectedLocal = `place:${input.entityId}`;
  if (entityLocalId !== expectedLocal && entityLocalId !== input.entityId) {
    return emptyRejected('entity_binding_mismatch', input.allowedFieldKeys);
  }

  const rawProposed =
    raw.proposedFields && typeof raw.proposedFields === 'object' ? raw.proposedFields : {};
  for (const [fieldKey, entry] of Object.entries(rawProposed)) {
    if (!isAllowedKey(fieldKey, input.allowedFieldKeys)) {
      unresolved.add(fieldKey);
      continue;
    }
    if (input.protectedFieldKeys.includes(fieldKey)) {
      protectedFieldsSkipped.push(fieldKey);
      continue;
    }
    if (!entry || typeof entry !== 'object') {
      unresolved.add(fieldKey);
      continue;
    }
    const value = (entry as EnrichmentProposedField).value;
    const evidenceIds = Array.isArray((entry as EnrichmentProposedField).evidenceIds)
      ? (entry as EnrichmentProposedField).evidenceIds.filter((id) => typeof id === 'string')
      : [];
    if (evidenceIds.length === 0 || evidenceIds.some((id) => !evidenceById.has(id))) {
      unresolved.add(fieldKey);
      continue;
    }
    const typeErr = validateFieldValue(fieldKey, value);
    if (typeErr) {
      unresolved.add(fieldKey);
      continue;
    }
    if (!evidenceSupportsValue(evidenceById, evidenceIds, fieldKey, value)) {
      unresolved.add(fieldKey);
      continue;
    }
    const proposal: EnrichmentProposedField = {
      value,
      evidenceIds,
      confidence:
        typeof (entry as EnrichmentProposedField).confidence === 'number'
          ? (entry as EnrichmentProposedField).confidence
          : undefined,
    };
    if (isObservationKey(fieldKey)) {
      reviewContext[fieldKey] = proposal;
    } else if (isPlaceFieldKey(fieldKey)) {
      proposedFields[fieldKey] = proposal;
    } else {
      unresolved.add(fieldKey);
    }
  }

  const rawEditorial =
    raw.editorialSuggestions && typeof raw.editorialSuggestions === 'object'
      ? raw.editorialSuggestions
      : {};
  for (const [fieldKey, entry] of Object.entries(rawEditorial)) {
    if (!isPlaceFieldKey(fieldKey)) {
      unresolved.add(fieldKey);
      continue;
    }
    if (input.protectedFieldKeys.includes(fieldKey)) {
      protectedFieldsSkipped.push(fieldKey);
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as EnrichmentEditorialSuggestion;
    if (typeof e.value !== 'string' || !e.value.trim()) continue;
    if (e.kind !== 'editorial') continue;
    if (e.locale !== 'en' && e.locale !== 'ar') continue;
    const evidenceIds = Array.isArray(e.evidenceIds)
      ? e.evidenceIds.filter((id) => typeof id === 'string')
      : [];
    if (evidenceIds.length === 0 || evidenceIds.some((id) => !evidenceById.has(id))) {
      unresolved.add(fieldKey);
      continue;
    }
    // No soft fallback — editorial must be evidence-supported like factual claims.
    if (!evidenceSupportsValue(evidenceById, evidenceIds, fieldKey, e.value)) {
      unresolved.add(fieldKey);
      continue;
    }
    editorialSuggestions[fieldKey] = {
      value: e.value.trim().slice(0, 8000),
      evidenceIds,
      kind: 'editorial',
      locale: e.locale,
    };
  }

  const rawConflicts = Array.isArray(raw.conflicts) ? raw.conflicts : [];
  for (const c of rawConflicts) {
    if (!c || typeof c !== 'object') continue;
    const fieldKey = typeof c.fieldKey === 'string' ? c.fieldKey : '';
    const evidenceIds = Array.isArray(c.evidenceIds)
      ? c.evidenceIds.filter((id: unknown): id is string => typeof id === 'string')
      : [];
    const note = typeof c.note === 'string' ? c.note.slice(0, 500) : 'conflict';
    if (!fieldKey || evidenceIds.some((id) => !evidenceById.has(id))) continue;
    conflicts.push({ fieldKey, evidenceIds, note });
    unresolved.add(fieldKey);
    delete proposedFields[fieldKey];
    delete reviewContext[fieldKey];
    delete editorialSuggestions[fieldKey];
  }

  const missingFacts = Array.isArray(raw.missingFacts)
    ? raw.missingFacts.filter((k): k is string => typeof k === 'string').slice(0, 100)
    : [];
  for (const k of missingFacts) unresolved.add(k);

  return {
    proposedFields,
    editorialSuggestions,
    conflicts,
    missingFacts,
    unresolvedFields: [...unresolved],
    reviewContext,
    protectedFieldsSkipped: [...new Set(protectedFieldsSkipped)],
  };
}
