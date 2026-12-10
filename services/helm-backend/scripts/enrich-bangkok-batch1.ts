/**
 * Apply Bangkok Must Visit enrichment batch 1 and publish experiences that clear the bar.
 *
 * Usage:
 *   npx tsx scripts/enrich-bangkok-batch1.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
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
  const seedPath = path.join(repoRoot, 'data/imports/thailand/bangkok/enrichment-batch1.v1.json');
  const migrations = [
    'supabase/migrations/20261210160000_curated_activities.sql',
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

      // Align place lifecycle when experience is publishable.
      if (outcome.placeId) {
        let placeLife = await catalogRepo.getPlaceLifecycle(outcome.placeId);
        let placeFrom = String(placeLife?.lifecycleStatus ?? 'draft') as LifecycleStatus;
        if (placeFrom === 'quality_hold') {
          await catalogRepo.transitionPlace({
            id: outcome.placeId,
            from: 'quality_hold',
            to: 'pending_verification',
            actorId: ACTOR_ID,
          });
          placeFrom = 'pending_verification';
        }
        if (placeFrom !== 'published' && placeFrom !== 'archived' && placeFrom !== 'rejected') {
          const startIdx = STEPS.indexOf(placeFrom);
          if (startIdx >= 0) {
            for (let i = startIdx; i < STEPS.length - 1; i += 1) {
              const next = STEPS[i + 1]!;
              const updated = await catalogRepo.transitionPlace({
                id: outcome.placeId,
                from: STEPS[i]!,
                to: next,
                actorId: ACTOR_ID,
              });
              if (!updated) break;
            }
          }
        }
      }

      let life = await provenanceRepo.getExperience(experienceId);
      let from = String(life?.lifecycleStatus ?? 'pending_verification') as LifecycleStatus;
      const slug = String(life?.slug ?? outcome.experienceSlug);

      if (from === 'quality_hold') {
        await provenanceRepo.transitionExperience({
          id: experienceId,
          from: 'quality_hold',
          to: 'pending_verification',
          actorId: ACTOR_ID,
        });
        from = 'pending_verification';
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

    const published = report.filter((r) => r.lifecycle === 'published' && r.readiness === 'ok').length;
    const blocked = report.filter((r) => r.readiness.startsWith('blocked:')).length;
    const summary = {
      batch: 'bangkok-enrichment-batch1',
      seeded: result.activities.length,
      published,
      blocked,
      report,
    };
    const outPath = path.join(
      repoRoot,
      'data/imports/thailand/bangkok/enrichment-batch1-report.json',
    );
    writeFileSync(outPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    console.log(`summary: published=${published} blocked=${blocked} report=${outPath}`);

    const rows = await db.execute(sql`
      select p.slug, p.lifecycle_status as place_life, e.lifecycle_status as exp_life, p.external_key
      from catalog.places p
      join catalog.experiences e on e.venue_place_id = p.id
      where p.external_key like 'manual:bangkok:%'
         or p.slug in (
           'wat-pho','jim-thompson-house','erawan-shrine','golden-mount-wat-saket',
           'iconsiam','chatuchak-weekend-market','mahanakhon-skywalk','museum-siam',
           'bangkok-art-and-culture-centre','lumphini-park','grand-palace','wat-arun'
         )
      order by p.slug
    `);
    console.log('db:');
    for (const row of rows as unknown as Array<Record<string, string>>) {
      console.log(`  ${row.slug}\tplace=${row.place_life}\texp=${row.exp_life}\t${row.external_key}`);
    }
  } finally {
    await client.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
