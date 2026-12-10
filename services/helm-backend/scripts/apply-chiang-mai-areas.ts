import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migration = path.join(repoRoot, 'supabase/migrations/20261212120000_chiang_mai_traveler_areas.sql');
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    await sql.unsafe(readFileSync(migration, 'utf8'));
    const dest = await sql<{ slug: string; lifecycle_status: string }[]>`
      select slug, lifecycle_status::text as lifecycle_status
      from catalog.destinations
      where slug = 'chiang-mai'
    `;
    const areas = await sql<{ slug: string }[]>`
      select a.slug
      from geo.areas a
      join geo.cities c on c.id = a.city_id
      where c.slug = 'chiang-mai'
      order by 1
    `;
    console.log(JSON.stringify({ dest, areas }, null, 2));
  } finally {
    await sql.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
