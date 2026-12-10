/**
 * One-off: upsert Bangkok curated demo itinerary into planner.curated_itineraries.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { parseCuratedItinerarySeed } from '../src/modules/planner/domain/curated-itinerary.ts';

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const demoPath = path.join(repoRoot, 'data/imports/thailand/bangkok/demo-itinerary.v1.json');
  const migrations = [
    'supabase/migrations/20261210201000_planner_curated_itineraries.sql',
    'supabase/migrations/20261211120000_bangkok_traveler_areas.sql',
  ];

  const client = postgres(databaseUrl, { max: 1 });
  try {
    for (const relative of migrations) {
      await client.unsafe(readFileSync(path.join(repoRoot, relative), 'utf8'));
      console.log(`migration: ensured ${path.basename(relative)}`);
    }

    const raw = JSON.parse(readFileSync(demoPath, 'utf8'));
    const itinerary = parseCuratedItinerarySeed(raw);

    const destinations = await client`
      select id from catalog.destinations
      where slug = ${itinerary.destinationSlug}
      limit 1
    `;
    const destinationId = destinations[0]?.id as string | undefined;
    if (!destinationId) {
      throw new Error(`destination not found: ${itinerary.destinationSlug}`);
    }

    const upserted = await client`
      insert into planner.curated_itineraries (
        destination_id, slug, title_en, is_demo, payload, updated_at
      ) values (
        ${destinationId}::uuid,
        ${itinerary.slug},
        ${itinerary.titleEn},
        ${itinerary.isDemo},
        ${client.json(raw as never)},
        now()
      )
      on conflict (destination_id, slug) do update set
        title_en = excluded.title_en,
        is_demo = excluded.is_demo,
        payload = excluded.payload,
        updated_at = now()
      returning id, slug, is_demo as "isDemo", title_en as "titleEn"
    `;

    console.log('upserted:', upserted[0]);

    const listed = await client`
      select ci.slug, ci.is_demo as "isDemo", ci.title_en as title
      from planner.curated_itineraries ci
      where ci.destination_id = ${destinationId}::uuid
      order by ci.is_demo desc, ci.slug
    `;
    console.log('bangkok curated:');
    for (const row of listed) {
      console.log(`  ${row.slug}\tisDemo=${row.isDemo}\t${row.title}`);
    }
  } finally {
    await client.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
