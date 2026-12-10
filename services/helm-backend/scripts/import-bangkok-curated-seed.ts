/**
 * Idempotent Bangkok curated seed import. Does NOT auto-publish.
 *
 * Applies quality_hold / pending_verification from seed publicationStatus.
 * Soft-checks publish bars for the §14 report only.
 *
 * Usage (requires DATABASE_URL):
 *   npx tsx scripts/import-bangkok-curated-seed.ts
 *   npx tsx scripts/import-bangkok-curated-seed.ts --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { diningSeedSchema } from '../src/modules/catalog/domain/dining-seed.ts';
import { activitySeedSchema } from '../src/modules/catalog/domain/activity-seed.ts';
import { nightlifeSeedSchema } from '../src/modules/catalog/domain/nightlife-seed.ts';
import { diningPublishReadiness } from '../src/modules/catalog/domain/dining-publish-bar.ts';
import { activityPublishReadiness } from '../src/modules/catalog/domain/activity-publish-bar.ts';
import { nightlifePublishReadiness } from '../src/modules/catalog/domain/nightlife-publish-bar.ts';
import { DiningSeedWriter } from '../src/modules/catalog/infrastructure/dining-seed.writer.ts';
import { ActivitySeedWriter } from '../src/modules/catalog/infrastructure/activity-seed.writer.ts';
import { NightlifeSeedWriter } from '../src/modules/catalog/infrastructure/nightlife-seed.writer.ts';
import { CatalogRepository } from '../src/modules/catalog/infrastructure/catalog.repository.ts';

const dryRun = process.argv.includes('--dry-run');

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const bangkokDir = path.join(repoRoot, 'data/imports/thailand/bangkok');
  const migrations = [
    'supabase/migrations/20261210140000_curated_dining.sql',
    'supabase/migrations/20261210160000_curated_activities.sql',
    'supabase/migrations/20261210190000_dining_dishes_and_estimates.sql',
    'supabase/migrations/20261210220000_curated_nightlife.sql',
    'supabase/migrations/20261211120000_bangkok_traveler_areas.sql',
    'supabase/migrations/20261211160000_bangkok_curated_seed_lifecycle.sql',
  ];

  const diningPath = path.join(bangkokDir, 'curated-dining-seed.v1.json');
  const activitiesPath = path.join(bangkokDir, 'curated-activities-seed.v1.json');
  const nightlifePath = path.join(bangkokDir, 'curated-nightlife-seed.v1.json');
  const transformReportPath = path.join(bangkokDir, 'curated-seed-transform-report.json');

  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);

  try {
    for (const relative of migrations) {
      await client.unsafe(readFileSync(path.join(repoRoot, relative), 'utf8'));
      console.log(`migration: ensured ${path.basename(relative)}`);
    }

    const diningSeed = diningSeedSchema.parse(JSON.parse(readFileSync(diningPath, 'utf8')));
    const activitySeed = activitySeedSchema.parse(JSON.parse(readFileSync(activitiesPath, 'utf8')));
    const nightlifeSeed = nightlifeSeedSchema.parse(JSON.parse(readFileSync(nightlifePath, 'utf8')));

    const diningWriter = new DiningSeedWriter(db as never);
    const activityWriter = new ActivitySeedWriter(db as never);
    const nightlifeWriter = new NightlifeSeedWriter(db as never);

    const diningResult = await diningWriter.apply(diningSeed, dryRun);
    const activityResult = await activityWriter.apply(activitySeed, dryRun);
    const nightlifeResult = await nightlifeWriter.apply(nightlifeSeed, dryRun);

    console.log(
      `dining: created=${diningResult.created} updated=${diningResult.updated} venues=${diningResult.venues.length}`,
    );
    console.log(
      `activities: created=${activityResult.created} updated=${activityResult.updated} activities=${activityResult.activities.length}`,
    );
    console.log(
      `nightlife: created=${nightlifeResult.created} updated=${nightlifeResult.updated} venues=${nightlifeResult.venues.length}`,
    );

    const repo = new CatalogRepository(db as never);
    const readiness: Array<{
      type: string;
      externalKey: string;
      lifecycle: string;
      readiness: string;
      wouldPublish: boolean;
    }> = [];

    if (!dryRun) {
      for (const outcome of diningResult.venues) {
        if (!outcome.placeId) continue;
        const snap = await repo.getDiningPublishSnapshot(outcome.placeId);
        const life = await repo.getPlaceLifecycle(outcome.placeId);
        const bar = snap ? diningPublishReadiness(snap) : { ok: false, reasons: ['no_snapshot'] };
        readiness.push({
          type: 'dining',
          externalKey: outcome.externalKey,
          lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
          readiness: bar.ok ? 'ok' : `blocked:${bar.reasons.join(',')}`,
          wouldPublish: bar.ok,
        });
      }

      for (const outcome of activityResult.activities) {
        if (!outcome.experienceId) continue;
        const snap = await repo.getActivityPublishSnapshot(outcome.experienceId);
        const life = await repo.getPlaceLifecycle(outcome.placeId);
        const bar = snap ? activityPublishReadiness(snap) : { ok: false, reasons: ['no_snapshot'] };
        readiness.push({
          type: 'activity',
          externalKey: outcome.externalKey,
          lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
          readiness: bar.ok ? 'ok' : `blocked:${bar.reasons.join(',')}`,
          wouldPublish: bar.ok,
        });
      }

      for (const outcome of nightlifeResult.venues) {
        if (!outcome.placeId) continue;
        const snap = await repo.getNightlifePublishSnapshot(outcome.placeId);
        const life = await repo.getPlaceLifecycle(outcome.placeId);
        const bar = snap ? nightlifePublishReadiness(snap) : { ok: false, reasons: ['no_snapshot'] };
        readiness.push({
          type: 'nightlife',
          externalKey: outcome.externalKey,
          lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
          readiness: bar.ok ? 'ok' : `blocked:${bar.reasons.join(',')}`,
          wouldPublish: bar.ok,
        });
      }
    }

    const lifecycleCounts = await db.execute(sql`
      select p.lifecycle_status::text as lifecycle, count(*)::int as n
      from catalog.places p
      where p.external_key like 'seed:bkk-%'
      group by p.lifecycle_status
      order by p.lifecycle_status
    `);

    const publishedSeedCount = await db.execute(sql`
      select count(*)::int as n
      from catalog.places p
      where p.external_key like 'seed:bkk-%'
        and p.lifecycle_status = 'published'
    `);

    let transformReport: Record<string, unknown> = {};
    try {
      transformReport = JSON.parse(readFileSync(transformReportPath, 'utf8')) as Record<string, unknown>;
    } catch {
      transformReport = {};
    }

    const report = {
      dryRun,
      autoPublished: false,
      transform: transformReport,
      import: {
        dining: {
          created: diningResult.created,
          updated: diningResult.updated,
          count: diningResult.venues.length,
        },
        activities: {
          created: activityResult.created,
          updated: activityResult.updated,
          count: activityResult.activities.length,
        },
        nightlife: {
          created: nightlifeResult.created,
          updated: nightlifeResult.updated,
          count: nightlifeResult.venues.length,
        },
      },
      lifecycleCounts: lifecycleCounts as unknown as Array<{ lifecycle: string; n: number }>,
      publishedFromCuratedSeed: Number(
        (publishedSeedCount as unknown as Array<{ n: number }>)[0]?.n ?? 0,
      ),
      readinessWouldPublish: readiness.filter((r) => r.wouldPublish).length,
      readinessBlocked: readiness.filter((r) => !r.wouldPublish).length,
      readinessSample: readiness.slice(0, 20),
      migrations,
      modifiedFilesHint: [
        'services/helm-backend/src/modules/catalog/domain/lifecycle.ts',
        'services/helm-backend/src/modules/catalog/domain/bangkok-curated-seed.transform.ts',
        'supabase/migrations/20261211160000_bangkok_curated_seed_lifecycle.sql',
        'data/imports/thailand/bangkok/curated-*-seed.v1.json',
      ],
      adminPath:
        'POST /v1/admin/catalog/places/{id}/transition — move quality_hold → pending_verification after pin/hours/maps verification; publish only when publish bar passes',
    };

    const outPath = path.join(bangkokDir, 'curated-seed-import-report.json');
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(`report written: ${outPath}`);
    console.log(JSON.stringify({
      dryRun,
      publishedFromCuratedSeed: report.publishedFromCuratedSeed,
      readinessWouldPublish: report.readinessWouldPublish,
      readinessBlocked: report.readinessBlocked,
      lifecycleCounts: report.lifecycleCounts,
    }, null, 2));
  } finally {
    await client.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
