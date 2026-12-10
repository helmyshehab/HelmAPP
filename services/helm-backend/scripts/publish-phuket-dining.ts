/**
 * One-off: seed Phuket dining JSON (helm dataset + curated overlay), then
 * advance lifecycle to published when diningPublishReadiness passes.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { diningSeedSchema } from '../src/modules/catalog/domain/dining-seed.ts';
import { phuketDiningSeedFromDataset } from '../src/modules/catalog/domain/phuket-dining-import.ts';
import { diningPublishReadiness } from '../src/modules/catalog/domain/dining-publish-bar.ts';
import { DiningSeedWriter } from '../src/modules/catalog/infrastructure/dining-seed.writer.ts';
import { CatalogRepository } from '../src/modules/catalog/infrastructure/catalog.repository.ts';
import type { LifecycleStatus } from '../src/modules/catalog/domain/lifecycle.ts';

const ACTOR_ID = '77777777-7777-7777-7777-777777777777';
const STEPS: LifecycleStatus[] = [
  'draft',
  'pending_verification',
  'verified',
  'approved',
  'published',
];

async function publishPlace(
  repo: CatalogRepository,
  placeId: string,
  externalKey: string,
  report: Array<{ slug: string; lifecycle: string; readiness: string }>,
) {
  const snap = await repo.getDiningPublishSnapshot(placeId);
  if (!snap) {
    report.push({ slug: externalKey, lifecycle: 'missing', readiness: 'no_snapshot' });
    return;
  }
  const readiness = diningPublishReadiness(snap);
  if (!readiness.ok) {
    const life = await repo.getPlaceLifecycle(placeId);
    report.push({
      slug: String(life?.slug ?? externalKey),
      lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
      readiness: `blocked:${readiness.reasons.join(',')}`,
    });
    return;
  }

  let life = await repo.getPlaceLifecycle(placeId);
  let from = String(life?.lifecycleStatus ?? 'pending_verification') as LifecycleStatus;
  const slug = String(life?.slug ?? externalKey);

  if (from === 'published') {
    report.push({ slug, lifecycle: from, readiness: 'ok' });
    return;
  }
  if (from === 'archived' || from === 'rejected') {
    report.push({ slug, lifecycle: from, readiness: 'skipped_terminal' });
    return;
  }

  const startIdx = STEPS.indexOf(from);
  if (startIdx < 0) {
    report.push({ slug, lifecycle: from, readiness: 'unexpected_status' });
    return;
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
      return;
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

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const helmPath = path.join(repoRoot, 'data/imports/thailand/phuket/helm-phuket-dining.json');
  const curatedPath = path.join(repoRoot, 'data/imports/thailand/phuket/dining-seed.v1.json');
  const migrations = [
    'supabase/migrations/20261210140000_curated_dining.sql',
    'supabase/migrations/20261210170000_phuket_traveler_areas.sql',
    'supabase/migrations/20261210180000_phuket_kata_area.sql',
    'supabase/migrations/20261210190000_dining_dishes_and_estimates.sql',
  ];
  const weeklyHoursPath = path.join(
    repoRoot,
    'supabase/migrations/20261210202000_phuket_dining_weekly_hours.sql',
  );

  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);

  try {
    for (const relative of migrations) {
      await client.unsafe(readFileSync(path.join(repoRoot, relative), 'utf8'));
      console.log(`migration: ensured ${path.basename(relative)}`);
    }

    // Weekly-hours SQL updates dining details; open the content-write gate first.
    await client.begin(async (tx) => {
      await tx`select set_config('catalog.content_write_helper', '1', true)`;
      await tx.unsafe(readFileSync(weeklyHoursPath, 'utf8'));
    });
    console.log('migration: ensured 20261210202000_phuket_dining_weekly_hours.sql');

    const writer = new DiningSeedWriter(db as never);
    const helmSeed = phuketDiningSeedFromDataset(JSON.parse(readFileSync(helmPath, 'utf8')));
    const helmResult = await writer.apply(helmSeed, false);
    console.log(
      `helm seed: created=${helmResult.created} updated=${helmResult.updated} venues=${helmResult.venues.length}`,
    );

    const curatedSeed = diningSeedSchema.parse(JSON.parse(readFileSync(curatedPath, 'utf8')));
    const curatedResult = await writer.apply(curatedSeed, false);
    console.log(
      `curated seed: created=${curatedResult.created} updated=${curatedResult.updated} venues=${curatedResult.venues.length}`,
    );

    const repo = new CatalogRepository(db as never);
    const report: Array<{ slug: string; lifecycle: string; readiness: string }> = [];
    const seen = new Set<string>();
    for (const outcome of [...helmResult.venues, ...curatedResult.venues]) {
      if (!outcome.placeId || seen.has(outcome.placeId)) continue;
      seen.add(outcome.placeId);
      await publishPlace(repo, outcome.placeId, outcome.externalKey, report);
    }

    const rows = await db.execute(sql`
      select p.slug, p.lifecycle_status as lifecycle, p.category
      from catalog.places p
      where p.category in ('restaurant', 'cafe')
        and (
          p.external_key like 'manual:phuket:%'
          or p.external_key like 'phuket-%'
          or p.slug like '%phuket%'
        )
      order by p.category, p.slug
    `);
    console.log('report:');
    for (const row of report) {
      console.log(`  ${row.slug}\t${row.lifecycle}\t${row.readiness}`);
    }
    console.log('db:');
    for (const row of rows as unknown as Array<{ slug: string; lifecycle: string; category: string }>) {
      console.log(`  ${row.category}\t${row.slug}\t${row.lifecycle}`);
    }
  } finally {
    await client.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
