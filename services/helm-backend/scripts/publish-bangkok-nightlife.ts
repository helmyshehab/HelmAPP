/**
 * Seed Bangkok nightlife (thin or curated) then advance to published
 * only when nightlifePublishReadiness passes (fail-closed).
 *
 * Default seed: nightlife-seed.v1.json (thin verified).
 * Use --seed curated for the research dump (expect mostly held until enrichment).
 *
 * Usage:
 *   npx tsx scripts/publish-bangkok-nightlife.ts
 *   npx tsx scripts/publish-bangkok-nightlife.ts --seed curated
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
  const seedKind = process.argv.includes('--seed')
    ? (process.argv[process.argv.indexOf('--seed') + 1] ?? 'thin')
    : 'thin';
  const seedFile =
    seedKind === 'curated'
      ? 'data/imports/thailand/bangkok/curated-nightlife-seed.v1.json'
      : 'data/imports/thailand/bangkok/nightlife-seed.v1.json';
  const seedPath = path.join(repoRoot, seedFile);
  const migrations = [
    'supabase/migrations/20261210220000_curated_nightlife.sql',
    'supabase/migrations/20261211120000_bangkok_traveler_areas.sql',
    'supabase/migrations/20261211160000_bangkok_curated_seed_lifecycle.sql',
  ];

  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);

  try {
    for (const relative of migrations) {
      await client.unsafe(readFileSync(path.join(repoRoot, relative), 'utf8'));
      console.log(`migration: ensured ${path.basename(relative)}`);
    }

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

      if (from === 'quality_hold') {
        report.push({ slug, lifecycle: from, readiness: 'skipped_quality_hold' });
        continue;
      }
      if (from === 'published') {
        report.push({ slug, lifecycle: from, readiness: 'ok' });
        continue;
      }
      if (from === 'archived' || from === 'rejected') {
        report.push({ slug, lifecycle: from, readiness: 'skipped_terminal' });
        continue;
      }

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
          from = 'draft';
          break;
        }
        from = next;
      }
      if (from === 'published') {
        report.push({ slug, lifecycle: from, readiness: 'ok' });
      }
    }

    console.log('report:');
    for (const row of report) {
      console.log(`  ${row.slug}\t${row.lifecycle}\t${row.readiness}`);
    }

    const published = await db.execute(sql`
      select count(*)::int as n
      from catalog.places p
      join catalog.place_nightlife_details n on n.place_id = p.id
      join catalog.destinations d on d.id = p.destination_id
      where d.slug = 'bangkok'
        and p.lifecycle_status = 'published'
    `);
    console.log(
      `published bangkok nightlife: ${(published as unknown as Array<{ n: number }>)[0]?.n ?? 0}`,
    );
  } finally {
    await client.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
