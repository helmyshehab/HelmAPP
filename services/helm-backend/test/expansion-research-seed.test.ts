import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateCatalogImport } from '../src/modules/catalog/domain/import-format.ts';
import {
  adaptExpansionResearchSeed,
  type IdentityRecord,
} from '../src/modules/catalog/domain/expansion-research-seed.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const seedPath = path.join(repoRoot, 'data/research/helm_expansion_seed_v2.json');

function researchSeed(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: 'seed-2-research',
    publication_allowed: false,
    notes: 'fixture',
    destinations: [
      {
        id: 'uluwatu',
        name: 'Uluwatu',
        country: 'ID',
        region: 'Bali',
        airport_codes: ['DPS'],
        areas: ['Bingin'],
        mode: 'merge',
      },
      {
        id: 'canggu',
        name: 'Canggu',
        country: 'ID',
        region: 'Bali',
        airport_codes: ['DPS'],
        areas: ['Berawa'],
        mode: 'merge',
      },
    ],
    places: [],
    itineraries: [],
    transfers: [],
    experience_research_queue: [],
    villa_targets: {},
    collections: [],
    neighborhood_research: [],
    quality_policy: {
      publication_allowed: false,
      preferred_rating: '4.5/5 or 8.8/10 with meaningful recent reviews',
      reject_if: ['closed or identity mismatch'],
      require_current_sources: true,
      manual_price_overrides_protected: true,
    },
    ...overrides,
  };
}

function place(overrides: Record<string, unknown> = {}) {
  return {
    id: 'uluwatu--the-edge-bali',
    destination_id: 'uluwatu',
    name: 'The Edge Bali',
    categories: ['accommodation', 'villa_candidate'],
    status: 'research_required',
    publish: false,
    source_urls: [],
    rating: null,
    review_count: null,
    coordinates: null,
    opening_hours: null,
    price: null,
    manual_price_override: null,
    verification_date: null,
    candidate_kind: 'named_place',
    quality_gate: 'pending',
    price_basis: 'entire_unit_per_night',
    private_pool_verified: false,
    exact_unit_verified: false,
    ...overrides,
  };
}

test('rejects an unknown seed schema without emitting records', () => {
  const result = adaptExpansionResearchSeed({ schema_version: 'seed-1', places: [] });
  assert.equal(result.ok, false);
  assert.equal(result.records.length, 0);
  assert.equal(result.preview.applyAuthorized, false);
});

test('existing catalog import rejects the research seed', () => {
  const result = validateCatalogImport(researchSeed({ places: [place()] }));
  assert.equal(result.ok, false);
});

test('quarantines blank names and does not mutate the seed', () => {
  const input = researchSeed({
    places: [
      place({ id: 'uluwatu--', name: '', categories: ['shopping'] }),
      place({
        id: 'canggu--',
        destination_id: 'canggu',
        name: '   ',
        categories: ['wellness'],
      }),
    ],
  });
  const before = JSON.stringify(input);
  const result = adaptExpansionResearchSeed(input);
  assert.equal(JSON.stringify(input), before);
  assert.equal(result.ok, true);
  assert.deepEqual(result.preview.quarantine, ['canggu--', 'uluwatu--']);
  for (const seedId of result.preview.quarantine) {
    const record = result.records.find((item) => item.seedId === seedId);
    assert.equal(record?.review.disposition, 'quarantine');
    assert.equal(record?.review.inventoryAction, 'not_inventory');
    assert.equal(record?.publicationStatus, 'not_promoted');
    assert.equal(record?.verificationStatus, 'not_verified');
  }
});

test('preserves an unknown price and does not turn a basis into a quote', () => {
  const result = adaptExpansionResearchSeed(researchSeed({ places: [place()] }));
  const record = result.records.find((item) => item.seedId === 'uluwatu--the-edge-bali');
  assert.ok(record);
  assert.deepEqual(record.price, {
    amount: null,
    currency: null,
    basis: 'entire_unit_per_night',
    occupancy: null,
    taxIncluded: null,
    quote: false,
  });
  assert.equal(record.manualPriceOverride, null);
  assert.equal(record.primaryCategory, 'accommodation');
  assert.equal(record.review.applicable, false);
  assert.ok(record.review.flags.includes('price_basis_without_amount'));
  assert.ok(record.review.flags.includes('private_pool_not_verified'));
  assert.equal(record.review.inventoryAction, 'proposed_create');
});

test('does not coerce dining into a catalog place category', () => {
  const result = adaptExpansionResearchSeed(
    researchSeed({
      places: [place({ id: 'uluwatu--warung', name: 'Warung', categories: ['dining'], price_basis: undefined })],
    }),
  );
  const record = result.records.find((item) => item.seedId === 'uluwatu--warung');
  assert.equal(record?.primaryCategory, null);
  assert.ok(record?.review.flags.includes('dining_subtype_unknown'));
  assert.ok(record?.review.flags.includes('unmapped_place_category'));
});

test('a null seed price cannot clear an approved manual price', () => {
  const index: IdentityRecord[] = [
    {
      helmId: 'place_patong_transfer',
      destinationId: 'uluwatu',
      externalKeys: ['uluwatu--the-edge-bali'],
      supplierKey: null,
      officialUrl: null,
      normalizedName: 'the edge bali',
      linkClass: 'approved_external_key',
      protectedManualPrice: { amount: 1700, currency: 'THB' },
    },
  ];
  const result = adaptExpansionResearchSeed(researchSeed({ places: [place()] }), {
    identityIndex: index,
  });
  const record = result.records.find((item) => item.seedId === 'uluwatu--the-edge-bali');
  assert.equal(record?.review.inventoryAction, 'skip');
  assert.equal(record?.review.applicable, false);
  assert.deepEqual(record?.review.protectedFields, [
    {
      helmId: 'place_patong_transfer',
      field: 'manualPrice',
      reason: 'null_seed_cannot_clear_approved_value',
      retained: { amount: 1700, currency: 'THB' },
    },
  ]);
});

test('same normalized name in another destination is not the same supplier', () => {
  const index: IdentityRecord[] = [
    {
      helmId: 'canggu_edge',
      destinationId: 'canggu',
      externalKeys: ['canggu--the-edge-bali'],
      supplierKey: null,
      officialUrl: 'https://example.com/canggu',
      normalizedName: 'the edge bali',
      linkClass: 'official_identity',
      protectedManualPrice: null,
    },
  ];
  const result = adaptExpansionResearchSeed(researchSeed({ places: [place()] }), {
    identityIndex: index,
  });
  const record = result.records.find((item) => item.seedId === 'uluwatu--the-edge-bali');
  assert.equal(record?.review.identityLinks.length, 0);
  assert.ok(record?.review.flags.includes('same_name_different_destination'));
  assert.equal(record?.review.inventoryAction, 'proposed_create');
});

test('name suggestions stay in review and ambiguous matches are duplicates', () => {
  const shared = {
    destinationId: 'uluwatu',
    supplierKey: null,
    officialUrl: null,
    normalizedName: 'the edge bali',
    linkClass: 'unverified_candidate' as const,
    protectedManualPrice: null,
  };
  const result = adaptExpansionResearchSeed(researchSeed({ places: [place()] }), {
    identityIndex: [
      { ...shared, helmId: 'helm_a', externalKeys: ['other-a'] },
      { ...shared, helmId: 'helm_b', externalKeys: ['other-b'] },
    ],
  });
  const record = result.records.find((item) => item.seedId === 'uluwatu--the-edge-bali');
  assert.equal(record?.review.inventoryAction, 'duplicate');
  assert.equal(record?.review.identityLinks.length, 2);
  assert.ok(record?.review.identityLinks.every((link) => link.reviewRequired));
  assert.ok(record?.review.identityLinks.every((link) => link.method === 'candidate_suggestion'));
});

test('official identity matches only in the same destination', () => {
  const result = adaptExpansionResearchSeed(
    researchSeed({
      places: [
        place({
          source_urls: ['https://theedgebali.com'],
        }),
      ],
    }),
    {
      identityIndex: [
        {
          helmId: 'edge_official',
          destinationId: 'uluwatu',
          externalKeys: [],
          supplierKey: null,
          officialUrl: 'https://theedgebali.com/',
          normalizedName: 'different name',
          linkClass: 'official_identity',
          protectedManualPrice: null,
        },
      ],
    },
  );
  const record = result.records.find((item) => item.seedId === 'uluwatu--the-edge-bali');
  assert.equal(record?.review.identityLinks[0]?.method, 'verified_supplier_or_official');
  assert.equal(record?.review.identityLinks[0]?.helmId, 'edge_official');
  assert.equal(record?.review.inventoryAction, 'proposed_update');
  assert.equal(record?.verificationStatus, 'not_verified');
});

test('a key that points at another destination is a conflict', () => {
  const result = adaptExpansionResearchSeed(researchSeed({ places: [place()] }), {
    identityIndex: [
      {
        helmId: 'wrong_dest',
        destinationId: 'canggu',
        externalKeys: ['uluwatu--the-edge-bali'],
        supplierKey: null,
        officialUrl: null,
        normalizedName: 'the edge bali',
        linkClass: 'helm_key',
        protectedManualPrice: null,
      },
    ],
  });
  const record = result.records.find((item) => item.seedId === 'uluwatu--the-edge-bali');
  assert.equal(record?.review.inventoryAction, 'conflict');
  assert.ok(record?.review.flags.includes('key_destination_mismatch'));
});

test('generic concepts and promoted seed claims are not inventory', () => {
  const result = adaptExpansionResearchSeed(
    researchSeed({
      publication_allowed: true,
      places: [
        place({
          id: 'uluwatu--surf-lesson',
          name: 'Surf lesson',
          categories: ['activity'],
          status: 'published',
          publish: true,
          private_pool_verified: true,
        }),
        place({
          id: 'canggu--surf-lesson',
          destination_id: 'canggu',
          name: 'Surf lesson',
          categories: ['activity'],
        }),
      ],
    }),
  );
  assert.equal(result.ok, false);
  assert.ok(result.fileFlags.includes('publication_allowed_forced_false'));
  const generic = result.records.filter((item) => item.review.flags.includes('generic_concept'));
  assert.equal(generic.length, 2);
  for (const record of generic) {
    assert.equal(record.review.inventoryAction, 'not_inventory');
    assert.equal(record.publicationStatus, 'not_promoted');
    assert.equal(record.verificationStatus, 'not_verified');
    assert.notEqual(record.privatePool, 'verified');
  }
  const uluwatu = generic.find((item) => item.seedId === 'uluwatu--surf-lesson');
  assert.ok(uluwatu?.review.flags.includes('seed_promoted_status_downgraded'));
  assert.ok(uluwatu?.review.flags.includes('seed_publish_true_ignored'));
  assert.equal(uluwatu?.privatePool, 'claimed_without_evidence');
  assert.equal(uluwatu?.review.identityLinks.length, 0);
});

test('invalid itinerary references and unresolved routes stay invalid', () => {
  const result = adaptExpansionResearchSeed(
    researchSeed({
      places: [place()],
      itineraries: [
        {
          destination_id: 'uluwatu',
          status: 'draft',
          days: [{ day: 1, ordered_candidate_ids: ['missing--place'], timing: 'resolve_locally', alternatives_required: true }],
        },
      ],
      transfers: [
        {
          origin: 'Nowhere',
          destination: 'Bingin',
          destination_id: 'uluwatu',
          mode: 'road',
          price: null,
          status: 'research_required',
        },
      ],
    }),
  );
  const itinerary = result.records.find((item) => item.recordType === 'itinerary_skeleton');
  const route = result.records.find((item) => item.recordType === 'route_candidate');
  assert.equal(itinerary?.review.disposition, 'invalid');
  assert.equal(route?.review.disposition, 'invalid');
  assert.equal(route?.reverseSynthesized, false);
});

test('adapts the immutable V2 seed as research and leaves it unpublished', () => {
  const raw = readFileSync(seedPath);
  const parsed: unknown = JSON.parse(raw.toString('utf8'));
  const before = JSON.stringify(parsed);
  const sha256 = createHash('sha256').update(raw).digest('hex');
  const result = adaptExpansionResearchSeed(parsed, { sourceSha256: sha256 });
  assert.equal(JSON.stringify(parsed), before);
  assert.equal(result.ok, true);
  assert.equal(result.preview.applyAuthorized, false);
  assert.equal(result.preview.counts.applicable, 0);
  assert.deepEqual(result.preview.quarantine, ['cappadocia--', 'uluwatu--']);
  assert.equal(result.records.filter((item) => item.recordType === 'place_candidate').length, 626);
  assert.ok(result.records.every((item) => item.publicationStatus === 'not_promoted'));
  assert.ok(result.records.every((item) => item.verificationStatus === 'not_verified'));
  assert.ok(result.records.every((item) => item.approvalStatus === 'not_approved'));
  assert.equal(result.preview.airports.every((airport) => airport.present), true);
  assert.equal(result.preview.corridors.every((corridor) => corridor.present), true);
  for (const seedId of [
    'uluwatu--surf-lesson',
    'canggu--surf-lesson',
    'canggu--cooking-class',
    'ubud--balinese-cooking-class',
    'seminyak--cooking-class',
  ]) {
    assert.ok(result.preview.genericConcepts.includes(seedId));
  }
  const surf = result.records.find((item) => item.seedId === 'uluwatu--surf-lesson');
  const otherSurf = result.records.find((item) => item.seedId === 'canggu--surf-lesson');
  assert.equal(surf?.review.identityLinks.length, 0);
  assert.equal(otherSurf?.review.identityLinks.length, 0);
  assert.ok(surf?.review.flags.includes('same_name_different_destination'));
  const repeated = adaptExpansionResearchSeed(parsed, { sourceSha256: sha256 });
  assert.deepEqual(repeated.preview.counts, result.preview.counts);
  assert.deepEqual(repeated.preview.quarantine, result.preview.quarantine);
});
