import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../package.json', import.meta.url));
const postgres = require('postgres');

const env = readFileSync('C:/Users/DELL/Desktop/HelmAPP/.env', 'utf8');
let url = env.split(/\r?\n/).find((e) => e.startsWith('DATABASE_URL='))?.slice(13).trim();
if ((url.startsWith('"') && url.endsWith('"')) || (url.startsWith("'") && url.endsWith("'"))) url = url.slice(1, -1);
const sql = postgres(url, { max: 1, onnotice() {} });
try {
  const rows = await sql`
    select e.slug, e.lifecycle_status, prof.activity_kind, count(o.id)::int as offers
    from catalog.experiences e
    join catalog.places p on p.id = e.venue_place_id
    left join catalog.experience_profiles prof on prof.experience_id = e.id
    left join pricing.offers o on o.experience_id = e.id and o.is_active = true
    where p.destination_id in (select id from catalog.destinations where slug = 'phuket')
      and e.lifecycle_status = 'published'
    group by e.slug, e.lifecycle_status, prof.activity_kind
    order by offers desc, e.slug
  `;
  console.log(JSON.stringify(rows, null, 2));
} finally {
  await sql.end({ timeout: 1 });
}
