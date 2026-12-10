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
    select e.slug, prof.opening_hours, prof.activity_kind, e.lifecycle_status
    from catalog.experiences e
    left join catalog.experience_profiles prof on prof.experience_id = e.id
    where e.slug in ('andamanda-phuket', 'phuket-elephant-sanctuary')
  `;
  console.log(JSON.stringify(rows, null, 2));
} finally {
  await sql.end({ timeout: 1 });
}
