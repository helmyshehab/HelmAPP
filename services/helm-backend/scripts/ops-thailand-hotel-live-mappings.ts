/**
 * Emit HOTEL_LIVE_QUOTE_MAPPINGS_JSON skeleton for published Thailand planner stays.
 * Looks up place UUIDs by external_key. Does NOT invent SerpAPI tokens — fill name/token
 * from Google Hotels evidence before enabling HOTEL_LIVE_QUOTES_ENABLED in staging.
 *
 * Local DATABASE_URL only.
 */
import { existsSync, readFileSync } from 'node:fs';
import postgres from 'postgres';

const TARGETS = [
  {
    externalKey: 'manual:bangkok:sukhumvit-planner-stay',
    destinationSlug: 'bangkok',
    placeholderName: 'REPLACE_WITH_EXACT_GOOGLE_HOTELS_NAME',
  },
  {
    externalKey: 'manual:phuket:patong-planner-stay',
    destinationSlug: 'phuket',
    placeholderName: 'REPLACE_WITH_EXACT_GOOGLE_HOTELS_NAME',
  },
] as const;

async function main() {
  const envPath = new URL('../../../.env', import.meta.url);
  const envFile = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
  let databaseUrl =
    process.env.DATABASE_URL ??
    envFile.split(/\r?\n/).find((line) => line.startsWith('DATABASE_URL='))?.slice('DATABASE_URL='.length).trim();
  if (!databaseUrl) throw new Error('DATABASE_URL required');
  if (
    (databaseUrl.startsWith('"') && databaseUrl.endsWith('"')) ||
    (databaseUrl.startsWith("'") && databaseUrl.endsWith("'"))
  ) {
    databaseUrl = databaseUrl.slice(1, -1);
  }
  const host = new URL(databaseUrl).hostname;
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error('refusing non-local database');
  }

  const sql = postgres(databaseUrl, { max: 1, onnotice() {} });
  try {
    const keys = TARGETS.map((t) => t.externalKey);
    const rows = await sql`
      select p.id::text as id, p.external_key, p.name_en, p.lifecycle_status::text as status, d.slug as dest
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      where p.external_key = any(${keys}::text[])
        and p.category = 'accommodation'
    `;
    const byKey = new Map(rows.map((r) => [String(r.external_key), r]));
    const mapping: Record<string, { name: string; token: string }> = {};
    const report: Array<Record<string, unknown>> = [];

    for (const target of TARGETS) {
      const row = byKey.get(target.externalKey);
      if (!row) {
        report.push({
          externalKey: target.externalKey,
          ok: false,
          detail: 'place missing — run publish-bangkok-stays / publish-phuket-planner-stay',
        });
        continue;
      }
      if (String(row.status) !== 'published') {
        report.push({
          externalKey: target.externalKey,
          id: row.id,
          ok: false,
          detail: `lifecycle_status=${row.status} (must be published)`,
        });
        continue;
      }
      mapping[String(row.id)] = {
        name: target.placeholderName,
        token: 'REPLACE_WITH_SERPAPI_PROPERTY_TOKEN',
      };
      report.push({
        externalKey: target.externalKey,
        destination: row.dest,
        id: row.id,
        catalogName: row.name_en,
        ok: true,
        detail: 'UUID ready — replace name/token from SerpAPI google_hotels evidence',
      });
    }

    console.log(
      JSON.stringify(
        {
          report,
          stagingEnv: {
            HOTEL_LIVE_QUOTES_ENABLED: 'true',
            HOTEL_TRAVELER_QUOTES_ENABLED: 'false',
            PLANNER_LIVE_ITINERARY_ENABLED: 'false',
            HOTEL_LIVE_QUOTE_SERPAPI_KEY: '(staging secret)',
            HOTEL_LIVE_QUOTE_MAPPINGS_JSON: mapping,
          },
          notes: [
            'Map only published Sukhumvit + Patong planner stays until persona smoke stays green.',
            'Exact SerpAPI name + property_token required or quotes stay unverified_quote.',
            'Combo flights/transfers remain synthetic; liveBudgetVerified stays false.',
          ],
        },
        null,
        2,
      ),
    );
    if (report.some((r) => r.ok !== true)) process.exitCode = 1;
  } finally {
    await sql.end({ timeout: 1 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
