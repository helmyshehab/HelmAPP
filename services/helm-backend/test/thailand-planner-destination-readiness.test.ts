import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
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
  } finally {
    await client?.end({ timeout: 1 });
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`);
    await adminSql.end({ timeout: 1 });
  }
});
