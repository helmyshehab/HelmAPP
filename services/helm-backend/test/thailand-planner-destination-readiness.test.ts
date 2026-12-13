import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { AuditService } from '../src/modules/audit/audit.service.ts';
import { AccommodationCandidateReviewService } from '../src/modules/catalog/application/accommodation-candidate-review.service.ts';
import { PlannerRepository } from '../src/modules/planner/infrastructure/planner.repository.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;

async function applyMigrations(targetUrl: string) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const files = listPlainPostgresMigrationFiles(repoRoot);
  const client = postgres(targetUrl, { max: 1 });
  try {
    for (const file of files) {
      await client.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
  } finally {
    await client.end({ timeout: 1 });
  }
}

/**
 * Expansion invariant: after the full migration chain, Bangkok and Phuket are
 * published with a priced planner stay the repository can shortlist.
 */
test('thailand planner destinations are stay-ready after migrations', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_ready_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let client: ReturnType<typeof postgres> | undefined;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    const disposableUrl = u.toString();
    await applyMigrations(disposableUrl);

    client = postgres(disposableUrl, { max: 1 });
    const db = drizzle(client, { schema });
    const plannerRepo = new PlannerRepository(db as never);

    for (const slug of ['bangkok', 'phuket'] as const) {
      const destinationId = await plannerRepo.resolveDestinationIdBySlug(slug);
      assert.ok(destinationId, `${slug} destination must resolve`);

      const stays = await plannerRepo.listEligibleStayCandidates(destinationId);
      assert.ok(
        stays.length >= 1,
        `${slug} must list at least one eligible planner stay (got ${stays.length})`,
      );
      assert.ok(
        stays.some((stay) => stay.areaSlug != null && stay.offerId != null),
        `${slug} eligible stays must include an area and offer`,
      );
    }

    const geo = await client`
      select
        (select count(*)::int from geo.cities where country_code = 'TH' and slug = 'phuket') as cities,
        (select count(*)::int
           from geo.areas a
           join geo.cities c on c.id = a.city_id
          where c.country_code = 'TH' and c.slug = 'phuket' and a.slug = 'patong') as patong,
        (select count(*)::int
           from catalog.destinations
          where slug = 'phuket' and city_id is not null and lifecycle_status = 'published') as dest
    `;
    assert.equal(geo[0]?.cities, 1);
    assert.equal(geo[0]?.patong, 1);
    assert.equal(geo[0]?.dest, 1);

    await t.test('the staged quote is private until approved and the approval is audited', async () => {
      const pg = client!;
      const destinationId = await plannerRepo.resolveDestinationIdBySlug('bangkok');
      const otherDestinationId = await plannerRepo.resolveDestinationIdBySlug('phuket');
      assert.ok(destinationId && otherDestinationId);
      const stay = (await plannerRepo.listEligibleStayCandidates(destinationId))[0]!;
      const otherStay = (await plannerRepo.listEligibleStayCandidates(otherDestinationId))[0]!;
      const helmId = 'HLM-BKK-HTL-099';
      const token = 'integration-property';
      const [actor] = await pg`insert into identity.user_accounts default values returning id::text`;
      assert.ok(actor?.id);
      await pg`update catalog.places set external_key = ${helmId} where id = ${stay.placeId}::uuid`;
      await pg`
        insert into catalog.accommodation_candidates (helm_id, destination_slug, source_name,
          source_record, identity_state, evidence, google_property_token, booking_mode)
        values (${helmId}, 'bangkok', ${stay.placeNameEn}, '{"target_tier":"core"}', 'provider_matched',
          ${JSON.stringify({ provider: { name: stay.placeNameEn, address: 'Fixture street address' } })}::text::jsonb,
          ${token}, 'hotel')
      `;
      await pg`
        insert into catalog.accommodation_price_observations (
          helm_id, property_token, market, check_in, check_out, adults, children, currency,
          total_minor, provider_search_id, observed_at
        ) values (${helmId}, ${token}, 'us', current_date + 15, current_date + 18, 2, 0, 'USD',
          15000, 'integration-search', now())
      `;
      const review = new AccommodationCandidateReviewService(db as never, new AuditService(db as never));
      const { items } = await review.list();
      assert.equal(items[0]?.helmId, helmId);
      assert.equal(items[0]?.priceCount, 1);
      assert.equal((await plannerRepo.listApprovedAccommodationMappings(destinationId)).length, 0);
      const approval = { helmId, placeId: stay.placeId, note: 'Verified fixture property', actorId: actor.id as string };
      await assert.rejects(review.linkPublished({ ...approval, market: 'eg' }));
      await assert.rejects(review.linkPublished({ ...approval, placeId: otherStay.placeId, market: 'us' }));
      const link = await review.linkPublished({ ...approval, market: 'us' });
      assert.equal(link.placeId, stay.placeId);
      const mappings = await plannerRepo.listApprovedAccommodationMappings(destinationId);
      assert.equal(mappings[0]?.mappingKey, 'serpapi:google_hotels:' + token);
      assert.deepEqual(mappings[0]?.metadata, { name: stay.placeNameEn, market: 'us', mode: 'hotel', helmId });
      const [audit] = await pg`
        select after_json ->> 'reason' as reason from ops.audit_events
        where action = 'catalog.accommodation.serpapi_link' and entity_id = ${stay.placeId}::uuid
      `;
      assert.equal(audit?.reason, approval.note);
      await pg`update catalog.intake_identity_mappings set approved = false where id = ${link.id}::uuid`;
      assert.equal((await plannerRepo.listApprovedAccommodationMappings(destinationId)).length, 0);
    });
  } finally {
    await client?.end({ timeout: 1 });
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`);
    await adminSql.end({ timeout: 1 });
  }
});
