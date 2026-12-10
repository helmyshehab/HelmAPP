import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../package.json', import.meta.url));
const postgres = require('postgres');

const env = readFileSync('C:/Users/DELL/Desktop/HelmAPP/.env', 'utf8');
let url = env.split(/\r?\n/).find((entry) => entry.startsWith('DATABASE_URL='))?.slice('DATABASE_URL='.length).trim();
if (!url) throw new Error('DATABASE_URL missing');
if ((url.startsWith('"') && url.endsWith('"')) || (url.startsWith("'") && url.endsWith("'"))) url = url.slice(1, -1);
const host = new URL(url).hostname;
if (!['localhost', '127.0.0.1', '::1'].includes(host)) throw new Error('refusing non-local database');

const sql = postgres(url, { max: 1, onnotice() {} });
try {
  const tables = await sql`
    select table_schema, table_name
    from information_schema.tables
    where (table_schema, table_name) in (
      ('catalog','place_dining_categories'),
      ('catalog','place_dining_items'),
      ('catalog','place_nightlife_details'),
      ('catalog','experience_profiles'),
      ('catalog','experience_curation_categories'),
      ('planner','curated_itineraries')
    )
    order by 1, 2
  `;
  const areas = await sql`
    select a.slug
    from geo.areas a
    join geo.cities c on c.id = a.city_id
    where c.slug = 'phuket' and c.country_code = 'TH'
    order by a.slug
  `;
  const places = await sql`
    select category, lifecycle_status, count(*)::int as n
    from catalog.places
    where destination_id in (
      select id from catalog.destinations where slug = 'phuket' or slug like 'phuket-%'
    )
    and category in ('restaurant','cafe','nightlife','attraction','activity')
    group by 1, 2
    order by 1, 2
  `;
  let curatedCount = null;
  try {
    const curated = await sql`select count(*)::int as n from planner.curated_itineraries`;
    curatedCount = curated[0]?.n ?? 0;
  } catch {
    curatedCount = null;
  }
  console.log(JSON.stringify({ tables, areas: areas.map((r) => r.slug), places, curated: curatedCount }, null, 2));
} finally {
  await sql.end({ timeout: 1 });
}
