import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../package.json', import.meta.url));
const postgres = require('postgres');

const env = readFileSync('C:/Users/DELL/Desktop/HelmAPP/.env', 'utf8');
let url = env.split(/\r?\n/).find((e) => e.startsWith('DATABASE_URL='))?.slice(13).trim();
if ((url.startsWith('"') && url.endsWith('"')) || (url.startsWith("'") && url.endsWith("'"))) url = url.slice(1, -1);
const sql = postgres(url, { max: 1, onnotice() {} });
try {
  const commercial = await sql`select count(*)::int as n from pricing.commercial_settings`;
  const fx = await sql`select base_currency, quote_currency, rate, effective_on from pricing.fx_references order by effective_on desc limit 5`;
  const stayOffers = await sql`
    select o.code, o.availability_status, o.is_active, count(rv.id)::int as rates
    from pricing.offers o
    left join pricing.offer_rate_versions rv on rv.offer_id = o.id
    where o.subject_kind = 'accommodation_unit'
    group by o.code, o.availability_status, o.is_active
    order by o.code
    limit 20
  `;
  console.log(JSON.stringify({ commercial: commercial[0], fx, stayOffers }, null, 2));
} finally {
  await sql.end({ timeout: 1 });
}
