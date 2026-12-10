import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../package.json', import.meta.url));
const postgres = require('postgres');

const env = readFileSync('C:/Users/DELL/Desktop/HelmAPP/.env', 'utf8');
let url = env.split(/\r?\n/).find((entry) => entry.startsWith('DATABASE_URL='))?.slice('DATABASE_URL='.length).trim();
if (!url) throw new Error('DATABASE_URL missing');
if ((url.startsWith('"') && url.endsWith('"')) || (url.startsWith("'") && url.endsWith("'"))) url = url.slice(1, -1);
if (!['localhost', '127.0.0.1', '::1'].includes(new URL(url).hostname)) throw new Error('refusing non-local database');

const sql = postgres(url, { max: 1, onnotice() {} });
try {
  const actor = await sql`select id::text from auth.users where id = '77777777-7777-7777-7777-777777777777'`;
  const anyActor = await sql`select id::text from auth.users order by created_at nulls last limit 3`;
  const curated = await sql`
    select ci.slug, ci.is_demo as "isDemo", ci.title_en as title
    from planner.curated_itineraries ci
    join catalog.destinations d on d.id = ci.destination_id
    where d.slug = 'phuket'
  `;
  console.log(JSON.stringify({ actor, anyActor, curated }, null, 2));
} finally {
  await sql.end({ timeout: 1 });
}
