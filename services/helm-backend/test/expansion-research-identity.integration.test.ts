import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { loadExpansionResearchIdentityIndex } from '../scripts/expansion-research-identity-index.ts';
import { adaptExpansionResearchSeed } from '../src/modules/catalog/domain/expansion-research-seed.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const localServer = process.env.HELM_EXPANSION_TEST_SERVER_URL;
const identitySeedKey = 'bangkok--the-quarter-ari';
const clientOptions = { max: 1, onnotice() {} };

test('identity-aware research preview preserves existing records in a disposable catalog', {
  skip: !localServer && 'Set HELM_EXPANSION_TEST_SERVER_URL to a local Postgres server with CREATE DATABASE.',
  timeout: 180_000,
}, async () => {
  const server = new URL(localServer!);
  assert.ok(['postgres:', 'postgresql:'].includes(server.protocol));
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(server.hostname),
    'The integration test runs only on loopback.');

  const databaseName = 'helm_qa_' + randomUUID().replaceAll('-', '');
  const databaseUrl = new URL(server);
  databaseUrl.pathname = '/' + databaseName;
  const maintenance = postgres(server.href, clientOptions);
  try {
    await maintenance`create database ${maintenance(databaseName)} template template0 encoding 'UTF8' locale 'C'`;
    try {
      const fixtureDatabase = postgres(databaseUrl.href, clientOptions);
      try {
        const migrations = path.join(root, 'supabase/migrations');
        const supabaseOnly = new Set((await readFile(path.join(migrations, 'SUPABASE_ONLY'), 'utf8'))
          .split(/\r?\n/).map((line) => line.trim()));
        for (const file of (await readdir(migrations)).sort()) {
          if (!file.endsWith('.sql') || supabaseOnly.has(file)) continue;
          await fixtureDatabase.unsafe(await readFile(path.join(migrations, file), 'utf8'));
        }
        await fixtureDatabase.unsafe(await readFile(path.join(root, 'supabase/seed.sql'), 'utf8'));

        const [place] = await fixtureDatabase<{ id: string }[]>`
          insert into catalog.places (destination_id, category, slug, name_en, name_ar, external_key)
          select id, 'accommodation', 'fixture-quarter-ari', 'The Quarter Ari', 'The Quarter Ari', ${identitySeedKey}
          from catalog.destinations where country_code = 'TH' and slug = 'bangkok'
          returning id::text
        `;
        assert.ok(place, 'The migrated catalog must include Bangkok.');
        await fixtureDatabase`
          insert into catalog.intake_identity_mappings (mapping_key, place_id, approved, approved_at)
          values ('qa-approved-quarter-ari', ${place.id}::uuid, true, now()),
                 ('qa-unapproved-quarter-ari', ${place.id}::uuid, false, null)
        `;
        const catalogSnapshot = () => fixtureDatabase`
          select
            (select jsonb_agg(to_jsonb(p) order by p.id) from catalog.places p) as places,
            (select jsonb_agg(to_jsonb(m) order by m.id) from catalog.intake_identity_mappings m) as mappings
        `;
        const before = await catalogSnapshot();
        const identityIndex = await loadExpansionResearchIdentityIndex(databaseUrl.href);
        const indexedPlace = identityIndex.find(({ helmId }) => helmId === place.id);
        assert.deepEqual(indexedPlace?.externalKeys, [identitySeedKey, 'qa-approved-quarter-ari']);

        const raw = await readFile(path.join(root, 'data/research/helm_expansion_seed_v2.json'));
        const result = adaptExpansionResearchSeed(JSON.parse(raw.toString('utf8')), {
          sourceSha256: createHash('sha256').update(raw).digest('hex'),
          identityIndex,
        });
        const candidate = result.records.find(({ seedId }) => seedId === identitySeedKey);
        assert.deepEqual(candidate?.review.identityLinks, [{
          helmId: place.id, method: 'helm_or_approved_key', reviewRequired: false, sameDestination: true,
        }]);
        assert.equal(result.ok, true);
        assert.equal(result.preview.counts.applicable, 0);
        assert.equal(result.preview.applyAuthorized, false);
        assert.deepEqual(await catalogSnapshot(), before);
        console.log(JSON.stringify({
          indexedPlaces: identityIndex.length,
          proposedIdentityLinks: result.preview.counts.proposedIdentityLinks,
          records: result.preview.counts.records,
          skip: result.preview.counts.skip,
          blockedProposedCreates: result.preview.counts.proposedCreate,
          applicable: result.preview.counts.applicable,
        }));
      } finally {
        await fixtureDatabase.end();
      }
    } finally {
      await maintenance`drop database ${maintenance(databaseName)}`;
    }
  } finally {
    await maintenance.end();
  }
});
