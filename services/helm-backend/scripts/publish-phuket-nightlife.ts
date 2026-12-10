/**
 * One-off: seed Phuket nightlife JSON, then advance lifecycle to published
 * when nightlifePublishReadiness passes.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { nightlifeSeedSchema } from '../src/modules/catalog/domain/nightlife-seed.ts';
import { nightlifePublishReadiness } from '../src/modules/catalog/domain/nightlife-publish-bar.ts';
import { NightlifeSeedWriter } from '../src/modules/catalog/infrastructure/nightlife-seed.writer.ts';
import { CatalogRepository } from '../src/modules/catalog/infrastructure/catalog.repository.ts';
import type { LifecycleStatus } from '../src/modules/catalog/domain/lifecycle.ts';

const ACTOR_ID = '77777777-7777-7777-7777-777777777777';
const STEPS: LifecycleStatus[] = [
  'pending_verification',
  'verified',
  'approved',
  'published',
];

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const seedPath = path.join(repoRoot, 'data/imports/thailand/phuket/nightlife-seed.v1.json');
  const migrationPath = path.join(
    repoRoot,
    'supabase/migrations/20261210220000_curated_nightlife.sql',
  );

  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);

  try {
    await client.unsafe(readFileSync(migrationPath, 'utf8'));
    console.log('migration: applied/ensured curated nightlife');

    const seed = nightlifeSeedSchema.parse(JSON.parse(readFileSync(seedPath, 'utf8')));
    const writer = new NightlifeSeedWriter(db as never);
    const result = await writer.apply(seed, false);
    console.log(
      `seed: created=${result.created} updated=${result.updated} venues=${result.venues.length}`,
    );

    const repo = new CatalogRepository(db as never);
    const report: Array<{ slug: string; lifecycle: string; readiness: string }> = [];

    for (const outcome of result.venues) {
      const placeId = outcome.placeId;
      if (!placeId) {
        report.push({ slug: outcome.externalKey, lifecycle: 'missing', readiness: 'no_place_id' });
        continue;
      }

      const snap = await repo.getNightlifePublishSnapshot(placeId);
      if (!snap) {
        report.push({ slug: outcome.externalKey, lifecycle: 'missing', readiness: 'no_snapshot' });
        continue;
      }
      const readiness = nightlifePublishReadiness(snap);
      if (!readiness.ok) {
        const life = await repo.getPlaceLifecycle(placeId);
        report.push({
          slug: String(life?.slug ?? outcome.externalKey),
          lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
          readiness: `blocked:${readiness.reasons.join(',')}`,
        });
        continue;
      }

      let life = await repo.getPlaceLifecycle(placeId);
      let from = String(life?.lifecycleStatus ?? 'pending_verification') as LifecycleStatus;
      const slug = String(life?.slug ?? outcome.externalKey);

      // Seed lands as pending_verification; walk the allowed chain to published.
      const startIdx = STEPS.indexOf(from);
      if (startIdx < 0) {
        report.push({ slug, lifecycle: from, readiness: 'unexpected_status' });
        continue;
      }
      for (let i = startIdx; i < STEPS.length - 1; i += 1) {
        const next = STEPS[i + 1]!;
        const updated = await repo.transitionPlace({
          id: placeId,
          from: STEPS[i]!,
          to: next,
          actorId: ACTOR_ID,
        });
        if (!updated) {
          life = await repo.getPlaceLifecycle(placeId);
          report.push({
            slug,
            lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
            readiness: `transition_failed:${STEPS[i]}->${next}`,
          });
          from = String(life?.lifecycleStatus ?? from) as LifecycleStatus;
          break;
        }
        from = next;
      }

      life = await repo.getPlaceLifecycle(placeId);
      report.push({
        slug,
        lifecycle: String(life?.lifecycleStatus ?? from),
        readiness: 'ok',
      });
    }

    // Confirm final DB state for nightlife places from this seed.
    const rows = await db.execute(sql`
      select p.slug, p.lifecycle_status as lifecycle
      from catalog.places p
      where p.category = 'nightlife'
        and p.external_key like 'manual:phuket:%'
      order by p.slug
    `);
    console.log('report:');
    for (const row of report) {
      console.log(`  ${row.slug}\t${row.lifecycle}\t${row.readiness}`);
    }
    console.log('db:');
    for (const row of rows as unknown as Array<{ slug: string; lifecycle: string }>) {
      console.log(`  ${row.slug}\t${row.lifecycle}`);
    }
  } finally {
    await client.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
