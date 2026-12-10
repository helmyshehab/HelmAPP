import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../package.json', import.meta.url));
const postgres = require('postgres');

const env = readFileSync('C:/Users/DELL/Desktop/HelmAPP/.env', 'utf8');
let url = env.split(/\r?\n/).find((e) => e.startsWith('DATABASE_URL='))?.slice(13).trim();
if ((url.startsWith('"') && url.endsWith('"')) || (url.startsWith("'") && url.endsWith("'"))) url = url.slice(1, -1);
const sql = postgres(url, { max: 1, onnotice() {} });
try {
  const hotels = await sql`
    select p.slug, p.category, p.lifecycle_status, count(o.id)::int as offers
    from catalog.places p
    left join catalog.accommodation_units u on u.place_id = p.id
    left join pricing.offers o on o.accommodation_unit_id = u.id and o.is_active = true
    where p.category = 'accommodation'
      and p.destination_id in (select id from catalog.destinations where slug = 'phuket')
    group by p.slug, p.category, p.lifecycle_status
    order by p.slug
    limit 20
  `;
  const free = await sql`
    select e.slug, e.lifecycle_status, prof.activity_kind
    from catalog.experiences e
    join catalog.places p on p.id = e.venue_place_id
    left join catalog.experience_profiles prof on prof.experience_id = e.id
    where p.destination_id in (select id from catalog.destinations where slug = 'phuket')
      and (prof.activity_kind = 'free_attraction' or e.lifecycle_status = 'published')
    order by e.slug
    limit 30
  `;
  console.log(JSON.stringify({ hotels, free }, null, 2));
} finally {
  await sql.end({ timeout: 1 });
}
