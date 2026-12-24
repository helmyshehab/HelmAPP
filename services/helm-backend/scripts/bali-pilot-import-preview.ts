/**
 * Read-only draft import preview for the 28 Bali pilot leads.
 * Runs the expansion research adapter against a disposable identity database,
 * joins the identity handoff and destination ledgers, and writes the checkpoint.
 *
 *   HELM_EXPANSION_IDENTITY_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:<port>/helm_qa_bali_preview \
 *     node --import tsx scripts/bali-pilot-import-preview.ts [--check] [--enrichment <file>] [outDir]
 *
 * --check compares the rebuilt outcomes with the saved preview.json and writes nothing.
 * --enrichment overlays a research enrichment file (Arabic names, verified locations, outcome holds)
 * and reports field changes against the baseline checkpoint; pass a separate outDir.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { adaptExpansionResearchSeed } from '../src/modules/catalog/domain/expansion-research-seed.ts';
import { catalogImportSchema } from '../src/modules/catalog/domain/import-format.ts';
import { loadExpansionResearchIdentityIndex } from './expansion-research-identity-index.ts';
import {
  ALILA_EXTERNAL_KEY,
  ALILA_PLACE_ID,
  ALILA_SEED_ID,
  assertDisposableDatabaseUrl,
} from './bali-pilot-import-preview-fixture.ts';

type Json = Record<string, any>;
type Outcome = 'link_existing_property' | 'proposed_draft_create_pending_identity_clearance' | 'blocked';

const DESTINATIONS = ['uluwatu', 'canggu', 'ubud', 'seminyak'] as const;
const OUTCOMES: Outcome[] = ['link_existing_property', 'proposed_draft_create_pending_identity_clearance', 'blocked'];
const PRICE_TOPIC = /price|rate|total|cost|fee/i;
const SOURCE_TYPE: Record<string, string> = {
  official_site: 'official_website',
  booking_engine: 'hotel_website',
  supplier_listing: 'booking_platform',
};
const UNPUBLISHED_PENDING =
  'Unpublished-record match: pending until an authorized read-only export is available. Absence from the published catalog is not proof the property is new.';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const readJson = (relative: string): Json => JSON.parse(readFileSync(path.join(repoRoot, relative), 'utf8'));

async function snapshot(databaseUrl: string): Promise<Json> {
  const db = postgres(databaseUrl, { max: 1, onnotice() {} });
  try {
    return await db.begin('read only', async (tx) => {
      const tables = await tx<{ s: string; t: string }[]>`
        select table_schema as s, table_name as t from information_schema.tables
        where table_schema in ('catalog', 'pricing') and table_type = 'BASE TABLE' order by 1, 2`;
      const fingerprints: Record<string, { rows: number; md5: string }> = {};
      for (const { s, t } of tables) {
        const [row] = await tx.unsafe(
          `select count(*)::int as rows, coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as md5 from "${s}"."${t}" x`,
        );
        if (!row) throw new Error(`no fingerprint for ${s}.${t}`);
        fingerprints[`${s}.${t}`] = { rows: row.rows, md5: row.md5 };
      }
      const [alila] = await tx`
        select p.id::text as id, p.external_key, p.name_en, p.lifecycle_status::text as place_status,
               d.slug as destination, d.lifecycle_status::text as destination_status
        from catalog.places p join catalog.destinations d on d.id = p.destination_id
        where p.id = ${ALILA_PLACE_ID}::uuid`;
      const manualRates = await tx`
        select v.version_no, v.price_component, v.party_basis::text, v.occupancy_code, v.price_unit::text,
               v.amount_kind::text, v.amount::text, v.currency::text, v.tax_inclusion::text,
               v.effective_from::text, v.effective_until::text, v.source_ref, v.verification_status
        from pricing.offer_rate_versions v
        join pricing.offers o on o.id = v.offer_id
        join catalog.accommodation_units u on u.id = o.accommodation_unit_id
        where u.place_id = ${ALILA_PLACE_ID}::uuid
        order by v.version_no, v.price_component`;
      const publishedBali = await tx`
        select slug from catalog.destinations
        where country_code = 'ID' and slug in ('uluwatu', 'canggu', 'ubud', 'seminyak') and lifecycle_status = 'published'
        order by slug`;
      return {
        fingerprints,
        alila: alila ?? null,
        manualRates: manualRates.map((row) => ({ ...row })),
        publishedBali: publishedBali.map((row) => row.slug),
      };
    });
  } finally {
    await db.end();
  }
}

function claimSupport(claims: Json[], ids: string[]) {
  const cited = ids.map((id) => claims.find((claim) => claim.id === id));
  return {
    allSupported: cited.length > 0 && cited.every((claim) => claim?.status === 'supported'),
    statuses: ids.map((id, index) => `${id}:${cited[index]?.status ?? 'missing'}`),
    sourceIds: [...new Set(cited.flatMap((claim) => claim?.source_ids ?? []))],
  };
}

function ledgerEvidence(lead: Json, ledger: Json) {
  const claims: Json[] = ledger.claims.filter((claim: Json) => claim.lead === lead.seed_id);
  const sourcesById = new Map<string, Json>(ledger.sources.map((source: Json) => [source.id, source]));
  const supportedNonPrice = claims.filter((claim) => claim.status === 'supported' && !PRICE_TOPIC.test(claim.topic));
  const sourceClaims = new Map<string, string[]>();
  for (const claim of supportedNonPrice) {
    for (const sourceId of claim.source_ids ?? []) {
      sourceClaims.set(sourceId, [...(sourceClaims.get(sourceId) ?? []), claim.id]);
    }
  }
  const sources = [...sourceClaims.entries()]
    .map(([sourceId, claimIds]) => ({ sourceId, claimIds, source: sourcesById.get(sourceId) }))
    .filter((entry) => entry.source?.url)
    .map(({ sourceId, claimIds, source }) => ({
      sourceType: SOURCE_TYPE[source!.publisher_type] ?? 'other',
      name: source!.title,
      url: source!.url,
      collectedAt: source!.retrieved_on ?? null,
      provenance: { sourceId, publisherType: source!.publisher_type, claimIds },
    }));
  const ratingClaims = claims
    .filter((claim) => claim.topic === 'rating' && claim.status === 'supported')
    .map((claim) => ({
      claimId: claim.id,
      claim: claim.claim,
      dateScope: claim.date_scope,
      sources: (claim.source_ids ?? []).map((id: string) => ({ sourceId: id, url: sourcesById.get(id)?.url ?? null })),
    }));
  const priceClaimIds = claims.filter((claim) => PRICE_TOPIC.test(claim.topic)).map((claim) => claim.id);
  return { claims, sources, ratingClaims, priceClaimIds };
}

const isVerified = (field: Json) => String(field?.status ?? '').startsWith('verified');

function applyEnrichment(seedId: string, fields: Json, enrichment: Json): void {
  const name = enrichment.arabicNames?.entries?.[seedId];
  if (name) {
    fields.nameAr = {
      required: true,
      status: 'editorial_draft',
      value: name.nameAr,
      label: name.label,
      basis: name.basis,
      sourceName: name.sourceName,
      officialArabicName: name.officialArabicName,
      pronunciationReview: name.pronunciationReview,
      referenceRenderings: name.referenceRenderings,
    };
  }
  for (const [field, entry] of [
    ['addressText', enrichment.location?.address?.[seedId]],
    ['coordinates', enrichment.location?.coordinates?.[seedId]],
  ] as const) {
    if (!entry || fields[field].status === 'in_ledger') continue;
    fields[field] = { required: false, status: entry.status, value: entry.value ?? null, baselineStatus: fields[field].status, enrichment: entry };
  }
  const destination = enrichment.location?.destination?.[seedId];
  if (destination) fields.destinationSlug = { ...fields.destinationSlug, enrichment: destination };
}

function contractCheck(outcome: Json) {
  const fields = outcome.importFields;
  const coordinates = fields.coordinates.value;
  const place = {
    externalKey: outcome.seedId,
    destinationSlug: fields.destinationSlug.value ?? '',
    category: 'accommodation',
    slug: outcome.seedId.split('--')[1],
    nameEn: outcome.name,
    nameAr: fields.nameAr.value ?? '',
    ...(fields.addressText.value ? { addressText: fields.addressText.value } : {}),
    ...(coordinates ? { latitude: coordinates.latitude, longitude: coordinates.longitude } : {}),
    sources: (fields.sources.value ?? []).slice(0, 20).map((source: Json) => ({
      sourceType: source.sourceType,
      name: String(source.name).slice(0, 200),
      url: source.url,
      ...(source.collectedAt ? { collectedAt: source.collectedAt } : {}),
    })),
  };
  const parsed = catalogImportSchema.safeParse({ formatVersion: 'helm.catalog.import.v1', places: [place] });
  return {
    contract: 'helm.catalog.import.v1',
    valid: parsed.success,
    issues: parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    note: 'Schema check of a candidate draft row only; slug is derived from the seed ID and the row is not submitted anywhere.',
  };
}

function buildLead(lead: Json, row: Json, ledger: Json, enrichment: Json | null) {
  const ledgerLead = ledger.leads.find((entry: Json) => entry.seed_id === lead.seed_id);
  const evidence = ledgerEvidence(lead, ledger);
  const isBerawa = ledgerLead?.identity_resolution === 'pending_two_candidates';
  const browseRegionPending = /removal from the .* shortlist is proposed/i.test(lead.ambiguity ?? '');
  const confirmedLink = (row.identityLinks ?? []).find(
    (link: Json) => link.helmId === ALILA_PLACE_ID && link.reviewRequired === false,
  );

  const address = claimSupport(evidence.claims, lead.address_claim_ids ?? []);
  const coordinates = claimSupport(evidence.claims, lead.coordinates_claim_ids ?? []);
  const addressField = isBerawa
    ? { status: 'candidate_only', value: null, note: 'Ledger address belongs to candidate (a) only; lead-level value stays blank.' }
    : lead.address && address.allSupported
      ? { status: 'in_ledger', value: lead.address, provenance: { claimIds: lead.address_claim_ids, sourceIds: address.sourceIds } }
      : lead.address
        ? { status: 'conflicted', value: null, ledgerClaims: address.statuses, note: 'A cited ledger claim is in conflict; resolve before carrying forward.' }
        : { status: 'missing', value: null };
  const coordinatesField = isBerawa
    ? { status: 'candidate_only', value: null, note: 'Ledger coordinates belong to candidate (a) only; lead-level value stays blank.' }
    : lead.coordinates && coordinates.allSupported
      ? {
          status: 'in_ledger',
          value: { latitude: lead.coordinates.lat, longitude: lead.coordinates.lng },
          provenance: { claimIds: lead.coordinates_claim_ids, sourceIds: coordinates.sourceIds, basis: 'as recorded by the cited sources, not surveyed' },
        }
      : lead.coordinates
        ? { status: 'conflicted', value: null, ledgerClaims: coordinates.statuses }
        : { status: 'missing', value: null };

  const draftFields = {
    nameAr: { required: true, status: 'missing', value: null, note: 'Required by helm.catalog.import.v1; no Arabic name in the seed or ledgers.' },
    destinationSlug: browseRegionPending
      ? { required: true, status: 'pending_decision', value: null, note: 'Browse-region decision pending.' }
      : { required: true, status: 'in_seed', value: lead.destination },
    addressText: { required: false, ...addressField },
    coordinates: { required: false, ...coordinatesField },
    sources: evidence.sources.length
      ? { required: false, status: 'in_ledger', value: evidence.sources, note: evidence.sources.length > 20 ? 'Contract accepts at most 20; staff choose which to import.' : undefined }
      : { required: false, status: 'missing', value: [] },
    rating: evidence.ratingClaims.length
      ? { required: false, status: 'in_ledger', value: null, evidence: evidence.ratingClaims, note: 'Contract needs one platform, value, scale and exact observedAt date; transcribe from a cited claim.' }
      : { required: false, status: 'missing', value: null },
    websiteUrl: { required: false, status: 'not_inferred', value: null, note: 'Not inferred from brand or booking pages.' },
    helmGeoCheck: { required: false, status: 'missing', value: null, note: 'HELM research gate, not an import field.' },
  } as Json;
  const fields: Json = confirmedLink
    ? Object.fromEntries(Object.entries(draftFields).map(([name, field]) => [name, {
        required: field.required,
        status: 'not_applicable',
        value: null,
        note: 'Linked to an existing property; its approved fields are preserved and no update is proposed.',
        ledgerEvidence: field.status === 'in_ledger' ? field : undefined,
      }]))
    : draftFields;
  if (enrichment && !confirmedLink) applyEnrichment(lead.seed_id, fields, enrichment);

  const inLedger = Object.entries(fields).filter(([, field]) => field.status === 'in_ledger').map(([name]) => name);
  const toCollect = Object.entries(fields)
    .filter(([, field]) => ['missing', 'conflicted', 'inconclusive', 'candidate_only', 'pending_decision'].includes(field.status))
    .map(([name, field]) => `${name} (${field.status})`);
  const toReview = Object.entries(fields)
    .filter(([, field]) => ['editorial_draft', 'verified_official_only'].includes(field.status))
    .map(([name, field]) => `${name} (${field.status})`);
  const hold = enrichment?.outcomeHolds?.[lead.seed_id];
  const hasLocation = Boolean(lead.address || lead.coordinates || isVerified(fields.addressText) || isVerified(fields.coordinates));

  let outcome: Outcome;
  let reason: string;
  const identityEvidence = [...(lead.evidence_needed ?? [])];
  if (lead.seed_id === ALILA_SEED_ID) {
    assert.ok(confirmedLink, 'Alila must link through the approved identity mapping');
    outcome = 'link_existing_property';
    reason = `Linked to user-confirmed property ${ALILA_PLACE_ID} through an approved identity mapping (seed key ${ALILA_SEED_ID} -> ${ALILA_EXTERNAL_KEY}); adapter action ${row.inventoryAction}; existing fields and manual prices preserved, no update proposed.`;
    identityEvidence.splice(0, identityEvidence.length, ...identityEvidence.filter((item) => !/catalog match/i.test(item)),
      `Unit-level ledger items still pending: ${ledgerLead?.reason ?? 'see ledger'}`);
  } else if (isBerawa) {
    outcome = 'blocked';
    reason = 'Seed name matches two different properties (14-room Joglo resort on Jl. Pantai Berawa vs a 2BR Nova Oasis villa); both candidates stay separate and unresolved, and the seed carries only a name.';
  } else if (hold) {
    assert.equal(hold.outcome, 'blocked', `${lead.seed_id}: enrichment holds may only block a lead`);
    outcome = 'blocked';
    reason = hold.reason;
    identityEvidence.splice(0, identityEvidence.length, ...hold.remaining);
  } else if (!hasLocation) {
    outcome = 'blocked';
    reason = `Pending location evidence: no verified address or coordinates, so no identity comparison is possible. ${lead.ambiguity}.`;
  } else if (browseRegionPending) {
    outcome = 'blocked';
    reason = `Browse-region decision pending: ${lead.ambiguity}. A draft cannot be placed until that decision is made.`;
  } else {
    assert.equal(row.inventoryAction, 'proposed_create', `${lead.seed_id}: unexpected adapter action`);
    outcome = 'proposed_draft_create_pending_identity_clearance';
    const ambiguity = lead.ambiguity && !/^none/i.test(lead.ambiguity) ? ` Open ambiguity: ${lead.ambiguity}.` : '';
    reason = `No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear.${ambiguity}`;
  }
  if (outcome !== 'link_existing_property') identityEvidence.push(UNPUBLISHED_PENDING);

  return {
    seedId: lead.seed_id,
    destination: lead.destination,
    name: lead.name,
    outcome,
    reason,
    linkedPropertyId: outcome === 'link_existing_property' ? ALILA_PLACE_ID : null,
    remainingEvidence: {
      identity: identityEvidence,
      importFieldsToCollect: toCollect,
      ...(enrichment ? { importFieldsToReview: toReview } : {}),
    },
    alreadyInLedgersMissingFromPreview: inLedger,
    importFields: fields,
    identityCandidates: isBerawa
      ? (ledgerLead.identity_candidates ?? []).map((candidate: Json) => ({
          candidateId: candidate.candidate_id,
          description: candidate.description,
          location: candidate.location,
          coordinates: candidate.coordinates,
          status: candidate.status,
          linkedToSeedId: candidate.linked_to_seed_id,
          claimIds: candidate.claim_ids,
        }))
      : undefined,
    identityRecheck: isBerawa && enrichment ? enrichment.location?.villaBerawa : undefined,
    siblingsKeptSeparate: lead.siblings_kept_separate,
    ledger: { verdict: ledgerLead?.verdict ?? null, reason: ledgerLead?.reason ?? null, claimCount: evidence.claims.length },
    priceRelatedClaims: {
      claimIds: evidence.priceClaimIds,
      usage: 'Staff research evidence only; never a bookable offer, rate version or traveler total. Not carried into import fields.',
    },
    adapter: {
      disposition: row.disposition,
      inventoryAction: row.inventoryAction,
      applicable: row.applicable,
      blockers: row.blockers,
      flags: row.flags,
      identityLinks: row.identityLinks,
      protectedFields: row.protectedFields,
    },
  };
}

function tallyCounts(outcomes: Json[]): Json {
  const count = (predicate: (o: Json) => boolean) => outcomes.filter(predicate).length;
  const fieldStatus = (field: string) => Object.fromEntries(
    [...new Set(outcomes.map((o) => o.importFields[field].status))].sort()
      .map((status) => [status, count((o) => o.importFields[field].status === status)]),
  );
  return {
    leads: outcomes.length,
    ...Object.fromEntries(OUTCOMES.map((o) => [o, count((x) => x.outcome === o)])),
    applicable: count((o) => o.adapter.applicable !== false),
    byDestination: Object.fromEntries(DESTINATIONS.map((d) => [
      d, Object.fromEntries(OUTCOMES.map((o) => [o, count((x) => x.destination === d && x.outcome === o)])),
    ])),
    importFieldStatus: Object.fromEntries(
      ['nameAr', 'destinationSlug', 'addressText', 'coordinates', 'sources', 'rating', 'websiteUrl', 'helmGeoCheck']
        .map((field) => [field, fieldStatus(field)]),
    ),
  };
}

function assertInvariants(outcomes: Json[], counts: Json, handoff: Json, enriched: boolean): void {
  const ids = outcomes.map((o) => o.seedId);
  assert.equal(ids.length, 28, 'expected 28 Bali leads');
  assert.equal(new Set(ids).size, 28, 'each seed ID must appear once');
  assert.deepEqual([...ids].sort(), handoff.leads.map((l: Json) => l.seed_id).sort(), 'rows must match the handoff leads');
  const alila = outcomes.find((o) => o.seedId === ALILA_SEED_ID)!;
  assert.equal(alila.outcome, 'link_existing_property');
  assert.equal(alila.linkedPropertyId, ALILA_PLACE_ID);
  assert.equal(counts.applicable, 0, 'no row may be applicable');
  assert.ok(outcomes.every((o) => o.adapter.blockers.includes('research_not_publishable')));
  assert.equal(OUTCOMES.reduce((sum, o) => sum + counts[o], 0), counts.leads);
  for (const d of DESTINATIONS) {
    assert.equal(OUTCOMES.reduce((sum, o) => sum + counts.byDestination[d][o], 0), outcomes.filter((o) => o.destination === d).length);
  }
  for (const [field, statuses] of Object.entries(counts.importFieldStatus as Record<string, Record<string, number>>)) {
    assert.equal(Object.values(statuses).reduce((sum, n) => sum + n, 0), counts.leads, `${field} coverage must cover every row`);
  }
  assert.ok(Object.values(alila.importFields as Record<string, Json>).every((f) => f.status === 'not_applicable'));
  const berawa = outcomes.find((o) => o.seedId === 'canggu--villa-berawa')!;
  assert.equal(berawa.outcome, 'blocked');
  assert.ok(berawa.identityCandidates.every((c: Json) => c.status === 'pending' && c.linkedToSeedId === false));
  assert.equal(berawa.importFields.addressText.status, 'candidate_only');
  const surf = outcomes.find((o) => o.seedId === 'uluwatu--uluwatu-surf-villas')!;
  assert.equal(surf.outcome, 'blocked');
  if (enriched) {
    assert.ok(outcomes.filter((o) => o.outcome === 'proposed_draft_create_pending_identity_clearance')
      .every((o) => o.importFields.nameAr.status === 'editorial_draft' && o.importFields.nameAr.value), 'every draft carries an editorial Arabic name');
  } else {
    assert.equal(surf.importFields.addressText.status, 'missing');
    assert.equal(surf.importFields.coordinates.status, 'missing');
  }
  const villaM = outcomes.find((o) => o.seedId === 'canggu--villa-m-bali-umalas')!;
  assert.equal(villaM.outcome, 'blocked');
  assert.equal(villaM.importFields.destinationSlug.status, 'pending_decision');
  assert.ok(outcomes.filter((o) => o.outcome !== 'link_existing_property')
    .every((o) => o.remainingEvidence.identity.includes(UNPUBLISHED_PENDING)), 'unpublished matching stays pending');
}

const LABEL: Record<Outcome, string> = {
  link_existing_property: 'Link to existing property',
  proposed_draft_create_pending_identity_clearance: 'Proposed draft create, pending identity clearance',
  blocked: 'Blocked',
};
const STATUS_SHORT: Record<string, string> = {
  in_ledger: 'in ledger',
  in_seed: 'in seed',
  missing: 'missing',
  conflicted: 'conflicted',
  candidate_only: 'candidate only',
  pending_decision: 'pending decision',
  not_inferred: 'not inferred',
  not_applicable: 'n/a (linked)',
  editorial_draft: 'editorial draft',
  verified_corroborated: 'verified (corroborated)',
  verified_official_only: 'verified (official only)',
  inconclusive: 'inconclusive',
};

function renderReadme(result: Json): string {
  const { counts, outcomes } = result;
  const cell = (text: string) => text.replace(/\|/g, '/').replace(/\r?\n/g, ' ');
  const field = (o: Json, name: string) => {
    const f = o.importFields[name];
    if (name === 'sources' && f.status === 'in_ledger') return `${f.value.length} in ledger`;
    if (name === 'rating' && f.status === 'in_ledger') return `${f.evidence.length} claim(s) in ledger`;
    return STATUS_SHORT[f.status] ?? f.status;
  };
  const statusLine = (name: string) =>
    Object.entries(counts.importFieldStatus[name]).map(([s, n]) => `${STATUS_SHORT[s] ?? s} ${n}`).join(', ');
  const enrichmentSection = result.enrichment ? [
    '## Enrichment against the baseline checkpoint',
    '',
    `Enrichment file: \`${result.enrichment.file}\` (checked ${result.enrichment.checkedOn}, SHA-256 \`${result.enrichment.sha256}\` over LF-normalized content). The saved file is the only input for reruns; nothing is fetched again, and \`--check\` fails if the file changes. Field changes from the baseline: ${result.gapChanges.closed} closed, ${result.gapChanges.closedPendingReview} filled but pending review (editorial Arabic names or official-only locations), ${result.gapChanges.stillOpenWithNewEvidence} still open with new evidence recorded. Outcome changes: ${result.gapChanges.outcomeChanges}.`,
    '',
    '| Lead | Field | Baseline | Now | Result |',
    '|---|---|---|---|---|',
    ...result.gapChanges.changes.map((c: Json) => `| ${c.seedId} | ${c.field} | ${STATUS_SHORT[c.before] ?? c.before} | ${STATUS_SHORT[c.after] ?? c.after} | ${(c.result ?? '').replaceAll('_', ' ')} |`),
    '',
    `Contract check of the ${outcomes.filter((o: Json) => o.contractCheck).length} draft rows against helm.catalog.import.v1: ${outcomes.filter((o: Json) => o.contractCheck?.valid).length} valid, ${outcomes.filter((o: Json) => o.contractCheck && !o.contractCheck.valid).length} invalid. Rows are checked in memory only and never submitted.`,
    '',
    '| Lead | Arabic display name (editorial draft) | Pronunciation review |',
    '|---|---|---|',
    ...outcomes.filter((o: Json) => o.importFields.nameAr.status === 'editorial_draft')
      .map((o: Json) => `| ${cell(o.name)} | ${o.importFields.nameAr.value} | ${o.importFields.nameAr.pronunciationReview ? 'yes' : 'no'} |`),
    '',
    'Recheck this enriched preview after the fixture step in Reproduce (from services/helm-backend):',
    '',
    '```powershell',
    `node --import tsx scripts/bali-pilot-import-preview.ts --check --enrichment ../../${result.enrichment.file} ../../${result.enrichment.outDir}`,
    '```',
    '',
  ] : [];
  return [
    result.enrichment ? '# Bali pilot import preview with enrichment (draft only), March 2027' : '# Bali pilot import preview (draft only), March 2027',
    '',
    `Read-only research checkpoint. Apply not authorized; Bali stays unpublished; exact-room stays stay off. Generated from \`${result.generatedFrom.gitHead.slice(0, 7)}\` with \`services/helm-backend/scripts/bali-pilot-import-preview.ts\` on a disposable Postgres database.`,
    '',
    `## Counts`,
    '',
    `${counts.leads} leads: ${counts.link_existing_property} link to an existing property, ${counts.proposed_draft_create_pending_identity_clearance} proposed draft create pending identity clearance, ${counts.blocked} blocked. ${counts.applicable} applicable.`,
    '',
    '| Destination | Link | Proposed draft create | Blocked |',
    '|---|---|---|---|',
    ...DESTINATIONS.map((d) => `| ${d} | ${counts.byDestination[d].link_existing_property} | ${counts.byDestination[d].proposed_draft_create_pending_identity_clearance} | ${counts.byDestination[d].blocked} |`),
    '',
    `Unpublished records: ${UNPUBLISHED_PENDING}`,
    '',
    'Price-related ledger claims are staff research evidence only. They are not offers, rate versions or traveler totals, and are not carried into import fields.',
    '',
    ...enrichmentSection,
    '## Outcomes',
    '',
    '| Lead | Destination | Outcome | Reason | Identity evidence still needed |',
    '|---|---|---|---|---|',
    ...outcomes.map((o: Json) => `| ${cell(o.name)} | ${o.destination} | ${LABEL[o.outcome as Outcome]} | ${cell(o.reason)} | ${cell(o.remainingEvidence.identity.filter((e: string) => e !== UNPUBLISHED_PENDING).join('; '))}${o.outcome !== 'link_existing_property' ? '; unpublished-record match' : ''} |`),
    '',
    '## Import fields against helm.catalog.import.v1',
    '',
    'Required by the contract: externalKey, destinationSlug, category, slug, nameEn, nameAr. The adapter blockers `no_source_urls`, `rating_unknown` and `coordinates_unknown` come from the seed carrying nulls; they are research gates, not contract errors. `helm_geo_not_checked` is a HELM research gate. Only `nameAr` is a contract requirement.',
    '',
    'Labels: "in ledger" means a supported ledger claim carries the fact (provenance in preview.json) but the seed did not. "in seed" means the seed supplies it. "missing" means no ledger evidence yet; the value is blank. "conflicted" means a cited claim is in conflict; the value is blank. "candidate only" means the evidence belongs to one unresolved identity candidate, not the lead. "pending decision" means a HELM placement decision is open. "not inferred" means the value is deliberately not derived from brand or booking pages. "n/a (linked)" means the lead links to an existing property whose approved fields are preserved; ledger facts are kept as evidence only.',
    '',
    `Coverage across all ${counts.leads} rows (each line sums to ${counts.leads}):`,
    '',
    '| Field | Coverage |',
    '|---|---|',
    ...['nameAr', 'destinationSlug', 'addressText', 'coordinates', 'sources', 'rating', 'websiteUrl', 'helmGeoCheck']
      .map((name) => `| ${name} | ${statusLine(name)} |`),
    '',
    '| Lead | nameAr | Destination | Address | Coordinates | Sources | Rating |',
    '|---|---|---|---|---|---|---|',
    ...outcomes.map((o: Json) => `| ${cell(o.name)} | ${field(o, 'nameAr')} | ${field(o, 'destinationSlug')} | ${field(o, 'addressText')} | ${field(o, 'coordinates')} | ${field(o, 'sources')} | ${field(o, 'rating')} |`),
    '',
    '## Database checks',
    '',
    `Catalog and pricing tables changed during the preview: ${result.database.tablesChangedDuringPreview.length ? result.database.tablesChangedDuringPreview.join(', ') : 'none'} (${result.database.tablesFingerprinted} tables fingerprinted in read-only transactions). Alila after preview: ${result.database.alila.id}, ${result.database.alila.external_key}. Manual rate rows on Alila fixture units: ${result.database.manualRates.length}. Published Bali destinations: ${result.database.publishedBali.length ? result.database.publishedBali.join(', ') : 'none'}.`,
    '',
    '## Reproduce',
    '',
    '```powershell',
    'docker run -d --name helm-qa-bali-preview -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55539:5432 postgres:15.14',
    '$env:HELM_EXPANSION_IDENTITY_DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:55539/helm_qa_bali_preview"',
    '# from services/helm-backend',
    'node --import tsx scripts/bali-pilot-import-preview-fixture.ts $env:HELM_EXPANSION_IDENTITY_DATABASE_URL',
    'node --import tsx scripts/bali-pilot-import-preview.ts --check   # compare with saved preview, writes nothing',
    'node --import tsx scripts/bali-pilot-import-preview.ts           # rewrite this checkpoint',
    'docker rm -f helm-qa-bali-preview',
    '```',
    '',
    'Focused verification (runs both scripts on fresh databases, including an ownership refusal and a failing --check on a changed copy):',
    '',
    '```powershell',
    '$env:HELM_EXPANSION_TEST_SERVER_URL = "postgres://postgres:postgres@127.0.0.1:55539/postgres"',
    'node --import tsx --test --test-concurrency=1 test/bali-pilot-import-preview.integration.test.ts',
    '```',
    '',
    'The fixture script writes only to a loopback helm_qa_ database. It marks each database it creates and refuses to recreate an existing database without that marker. Both scripts refuse non-loopback hosts, non-helm_qa_ names and the local Supabase database port 54322. The preview script reads in read-only transactions.',
    '',
  ].join('\n');
}

const stableOutcomes = (outcomes: Json[]) => JSON.stringify(outcomes);

const CLOSED_STATUSES = new Set(['in_ledger', 'in_seed', 'editorial_draft', 'verified_corroborated', 'verified_official_only', 'not_applicable']);

function compareWithBaseline(outcomes: Json[], baseline: Json) {
  const changes: Json[] = [];
  for (const outcome of outcomes) {
    const before = baseline.outcomes.find((o: Json) => o.seedId === outcome.seedId);
    if (!before) throw new Error(`baseline missing ${outcome.seedId}`);
    if (before.outcome !== outcome.outcome) {
      changes.push({ seedId: outcome.seedId, field: 'outcome', before: before.outcome, after: outcome.outcome });
    }
    for (const field of Object.keys(outcome.importFields)) {
      const from = before.importFields[field]?.status;
      const to = outcome.importFields[field].status;
      if (from !== to) {
        changes.push({
          seedId: outcome.seedId,
          field,
          before: from,
          after: to,
          result: CLOSED_STATUSES.has(to) ? (to === 'editorial_draft' || to === 'verified_official_only' ? 'closed_pending_review' : 'closed') : 'still_open',
        });
      }
    }
  }
  const tally = (result: string) => changes.filter((c) => c.result === result).length;
  return { closed: tally('closed'), closedPendingReview: tally('closed_pending_review'), stillOpenWithNewEvidence: tally('still_open'), outcomeChanges: changes.filter((c) => c.field === 'outcome').length, changes };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const enrichmentIndex = args.indexOf('--enrichment');
  const enrichmentPath = enrichmentIndex >= 0 ? args[enrichmentIndex + 1] : undefined;
  if (enrichmentIndex >= 0 && !enrichmentPath) throw new Error('--enrichment needs a file path.');
  const positional = args.filter((arg, index) => !arg.startsWith('--') && (enrichmentIndex < 0 || index !== enrichmentIndex + 1));
  const baselineDir = path.join(repoRoot, 'data/research/bali-import-preview-2027-03');
  const outDir = path.resolve(positional[0] ?? baselineDir);
  const comparable = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const fromBaseline = path.relative(comparable(baselineDir), comparable(outDir));
  if (enrichmentPath && !fromBaseline.startsWith('..') && !path.isAbsolute(fromBaseline)) {
    throw new Error('Refusing: write an enriched preview to its own outDir, not over the baseline checkpoint.');
  }
  const enrichmentRaw = enrichmentPath ? readFileSync(path.resolve(enrichmentPath)) : null;
  const enrichment: Json | null = enrichmentRaw ? JSON.parse(enrichmentRaw.toString('utf8')) : null;
  const enrichmentSha256 = enrichmentRaw
    ? createHash('sha256').update(enrichmentRaw.toString('utf8').replace(/\r\n/g, '\n')).digest('hex')
    : null;
  const databaseUrl = process.env.HELM_EXPANSION_IDENTITY_DATABASE_URL;
  if (!databaseUrl) throw new Error('Set HELM_EXPANSION_IDENTITY_DATABASE_URL to the disposable helm_qa_ database.');
  assertDisposableDatabaseUrl(databaseUrl);

  const before = await snapshot(databaseUrl);
  const seedFile = 'data/research/helm_expansion_seed_v2.json';
  const raw = readFileSync(path.join(repoRoot, seedFile));
  const sourceSha256 = createHash('sha256').update(raw.toString('utf8').replace(/\r\n/g, '\n')).digest('hex');
  const identityIndex = await loadExpansionResearchIdentityIndex(databaseUrl);
  const adapted = adaptExpansionResearchSeed(JSON.parse(raw.toString('utf8')), { sourceSha256, identityIndex });
  const after = await snapshot(databaseUrl);
  const changed = Object.keys({ ...before.fingerprints, ...after.fingerprints })
    .filter((key) => JSON.stringify(before.fingerprints[key]) !== JSON.stringify(after.fingerprints[key]));
  assert.deepEqual(changed, [], 'catalog and pricing tables must not change');
  assert.deepEqual(after.alila, before.alila, 'Alila identity must not change');
  assert.deepEqual(after.manualRates, before.manualRates, 'Alila manual rates must not change');
  assert.equal(after.alila?.id, ALILA_PLACE_ID);
  assert.equal(after.alila?.external_key, ALILA_EXTERNAL_KEY);
  assert.deepEqual(after.publishedBali, [], 'Bali destinations must stay unpublished');
  assert.equal(adapted.preview.counts.applicable, 0);

  const handoff = readJson('data/research/bali-catalog-identity-review-2027-03.json');
  const ledgers = Object.fromEntries(DESTINATIONS.map((d) => [d, readJson(`data/research/${d}-pilot-2027-03/proposed-normalized-records.json`)]));
  const outcomes = handoff.leads.map((lead: Json) => {
    const row = adapted.preview.rows.find((entry: Json) => entry.seedId === lead.seed_id);
    const ledger = ledgers[lead.destination];
    if (!row || !ledger) throw new Error(`no adapter row or ledger for ${lead.seed_id}`);
    const built: Json = buildLead(lead, row, ledger, enrichment);
    if (enrichment && built.outcome === 'proposed_draft_create_pending_identity_clearance') built.contractCheck = contractCheck(built);
    return built;
  });
  const counts = tallyCounts(outcomes);
  assertInvariants(outcomes, counts, handoff, Boolean(enrichment));
  const gapChanges = enrichment ? compareWithBaseline(outcomes, JSON.parse(readFileSync(path.join(baselineDir, 'preview.json'), 'utf8'))) : undefined;

  if (check) {
    const saved = JSON.parse(readFileSync(path.join(outDir, 'preview.json'), 'utf8'));
    assert.equal(stableOutcomes(outcomes), stableOutcomes(saved.outcomes), 'outcomes differ from saved preview.json');
    assert.deepEqual(counts, saved.counts, 'counts differ from saved preview.json');
    assert.equal(sourceSha256, saved.generatedFrom.seedSha256, 'seed file differs from the saved checkpoint');
    assert.equal(enrichmentSha256, saved.enrichment?.sha256 ?? null, 'enrichment file differs from the saved preview');
    console.log(JSON.stringify({ check: 'pass', counts: { leads: counts.leads, link: counts.link_existing_property,
      proposedDraftCreate: counts.proposed_draft_create_pending_identity_clearance, blocked: counts.blocked,
      applicable: counts.applicable }, tablesChanged: changed, alila: after.alila, manualRates: after.manualRates }, null, 2));
    return;
  }

  const result = {
    schemaVersion: 'bali-import-preview-2027-03-2',
    mode: enrichment ? 'draft_only_read_only_preview_with_enrichment' : 'draft_only_read_only_preview',
    ...(enrichment && enrichmentPath && enrichmentRaw ? {
      enrichment: {
        file: path.relative(repoRoot, path.resolve(enrichmentPath)).replaceAll('\\', '/'),
        sha256: enrichmentSha256,
        checkedOn: enrichment.checkedOn,
        outDir: path.relative(repoRoot, outDir).replaceAll('\\', '/'),
        baseline: 'data/research/bali-import-preview-2027-03/preview.json',
      },
      gapChanges,
    } : {}),
    applyAuthorized: false,
    publicationAllowed: false,
    generatedFrom: {
      gitHead: execFileSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      runner: 'services/helm-backend/scripts/bali-pilot-import-preview.ts',
      fixture: 'services/helm-backend/scripts/bali-pilot-import-preview-fixture.ts',
      seedFile,
      seedSha256: sourceSha256,
      seedSha256Basis: 'UTF-8 content with CRLF normalized to LF',
      identityHandoff: 'data/research/bali-catalog-identity-review-2027-03.json',
      ledgers: DESTINATIONS.map((d) => `data/research/${d}-pilot-2027-03/proposed-normalized-records.json`),
      importContract: 'helm.catalog.import.v1 (services/helm-backend/src/modules/catalog/domain/import-format.ts)',
    },
    database: {
      kind: 'disposable postgres on loopback, helm_qa_ database, fixture only',
      fixtures: [
        'Draft destinations uluwatu, canggu, ubud, seminyak (country ID, unpublished)',
        `Alila Villas Uluwatu at the user-confirmed ID ${ALILA_PLACE_ID}, external_key ${ALILA_EXTERNAL_KEY} (draft in the fixture)`,
        `Approved identity mapping ${ALILA_SEED_ID} -> ${ALILA_PLACE_ID} (represents the user confirmation)`,
        'One Alila unit, offer and approved manual rate (preservation probe only)',
      ],
      tablesFingerprinted: Object.keys(before.fingerprints).length,
      tablesChangedDuringPreview: changed,
      alila: after.alila,
      manualRates: after.manualRates,
      publishedBali: after.publishedBali,
    },
    unpublishedRecordMatching: UNPUBLISHED_PENDING,
    adapterSummary: {
      ok: adapted.ok,
      indexedPlaces: identityIndex.length,
      proposedIdentityLinks: adapted.preview.counts.proposedIdentityLinks,
      records: adapted.preview.counts.records,
      applicable: adapted.preview.counts.applicable,
    },
    counts,
    outcomes,
  };

  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'preview.json'), `${JSON.stringify(result, null, 2)}\n`);
  writeFileSync(path.join(outDir, 'counts.json'), `${JSON.stringify(counts, null, 2)}\n`);
  writeFileSync(path.join(outDir, 'adapter-dry-run.preview.json'), `${JSON.stringify(adapted.preview, null, 2)}\n`);
  writeFileSync(path.join(outDir, 'README.md'), renderReadme(result));
  console.log(JSON.stringify({ written: outDir, counts }, null, 2));
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
