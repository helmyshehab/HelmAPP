/**
 * One-off: seed Bangkok thin activities JSON, then advance experience lifecycle
 * to published when activityPublishReadiness passes.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { activitySeedSchema } from '../src/modules/catalog/domain/activity-seed.ts';
import { activityPublishReadiness } from '../src/modules/catalog/domain/activity-publish-bar.ts';
import { ActivitySeedWriter } from '../src/modules/catalog/infrastructure/activity-seed.writer.ts';
import { CatalogRepository } from '../src/modules/catalog/infrastructure/catalog.repository.ts';
import { CatalogProvenanceRepository } from '../src/modules/catalog/infrastructure/catalog-provenance.repository.ts';
import type { LifecycleStatus } from '../src/modules/catalog/domain/lifecycle.ts';

const ACTOR_ID = '77777777-7777-7777-7777-777777777777';
const STEPS: LifecycleStatus[] = [
  'draft',
  'pending_verification',
  'verified',
  'approved',
  'published',
];

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const pilot = process.argv.includes('--national-museum-pilot');
  const krabi = process.argv.includes('--krabi');
  if (pilot && krabi) throw new Error('Choose one activity publishing scope');
  if ((pilot || krabi) && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(databaseUrl).hostname)) {
    throw new Error('The selected scope may only be published on a local database');
  }
  const city = krabi ? 'krabi' : 'bangkok';
  const seedPath = path.join(repoRoot, 'data/imports/thailand', city,
    pilot ? 'national-museum-pilot.v1.json' : 'activities-seed.v1.json');

  const migrations = [
    'supabase/migrations/20261210160000_curated_activities.sql',
    'supabase/migrations/20261211120000_bangkok_traveler_areas.sql',
  ];

  const client = postgres(databaseUrl, { max: 1 });
  const db = drizzle(client);

  try {
    for (const relative of pilot || krabi ? [] : migrations) {
      await client.unsafe(readFileSync(path.join(repoRoot, relative), 'utf8'));
      console.log(`migration: ensured ${path.basename(relative)}`);
    }

    const seed = activitySeedSchema.parse(JSON.parse(readFileSync(seedPath, 'utf8')));
    const writer = new ActivitySeedWriter(db as never);
    const result = await writer.apply(seed, false);
    console.log(
      `seed: created=${result.created} updated=${result.updated} activities=${result.activities.length}`,
    );

    const catalogRepo = new CatalogRepository(db as never);
    const provenanceRepo = new CatalogProvenanceRepository(db as never);
    const report: Array<{ slug: string; lifecycle: string; readiness: string }> = [];

    for (const outcome of result.activities) {
      const experienceId = outcome.experienceId;
      if (!experienceId) {
        report.push({
          slug: outcome.experienceSlug,
          lifecycle: 'missing',
          readiness: 'no_experience_id',
        });
        continue;
      }

      const snap = await catalogRepo.getActivityPublishSnapshot(experienceId);
      if (!snap) {
        report.push({
          slug: outcome.experienceSlug,
          lifecycle: 'missing',
          readiness: 'no_snapshot',
        });
        continue;
      }
      const readiness = activityPublishReadiness(snap);
      if (!readiness.ok) {
        const life = await provenanceRepo.getExperience(experienceId);
        report.push({
          slug: String(life?.slug ?? outcome.experienceSlug),
          lifecycle: String(life?.lifecycleStatus ?? 'unknown'),
          readiness: `blocked:${readiness.reasons.join(',')}`,
        });
        continue;
      }

      if (krabi && outcome.placeId) {
        const place = await catalogRepo.getPlaceLifecycle(outcome.placeId);
        const placeStage = STEPS.indexOf(place?.lifecycleStatus as LifecycleStatus);
        if (placeStage < 0) throw new Error('The activity venue lifecycle needs review');
        for (let stage = placeStage + 1; stage < STEPS.length; stage++) {
          const updated = await catalogRepo.transitionPlace({ id: outcome.placeId,
            from: STEPS[stage - 1]!, to: STEPS[stage]!, actorId: ACTOR_ID });
          if (!updated) throw new Error('The activity venue changed during publication');
        }
      }
      let life = await provenanceRepo.getExperience(experienceId);
      let from = String(life?.lifecycleStatus ?? 'pending_verification') as LifecycleStatus;
      const slug = String(life?.slug ?? outcome.experienceSlug);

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
        const updated = await provenanceRepo.transitionExperience({
          id: experienceId,
          from: STEPS[i]!,
          to: next,
          actorId: ACTOR_ID,
        });
        if (!updated) {
          life = await provenanceRepo.getExperience(experienceId);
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

      life = await provenanceRepo.getExperience(experienceId);
      report.push({
        slug,
        lifecycle: String(life?.lifecycleStatus ?? from),
        readiness: 'ok',
      });
    }

    const rows = await db.execute(sql`
      select e.slug, e.lifecycle_status as lifecycle
      from catalog.experiences e
      join catalog.places p on p.id = e.venue_place_id
      where p.destination_id in (
        select id from catalog.destinations where slug = ${city} or slug like ${city + '-%'}
      )
      order by e.slug
    `);
    console.log('report:');
    for (const row of report) {
      console.log(`  ${row.slug}\t${row.lifecycle}\t${row.readiness}`);
    }
    if (krabi && report.some(({ lifecycle }) => lifecycle !== 'published')) process.exitCode = 1;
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
