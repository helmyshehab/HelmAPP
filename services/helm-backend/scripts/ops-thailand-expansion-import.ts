import { readFileSync } from 'node:fs';
import postgres from 'postgres';

const input = new URL('../../../data/imports/thailand/krabi/thailand-expansion-staging.v1.json', import.meta.url);
const seed = JSON.parse(readFileSync(input, 'utf8')) as {
  version: string;
  places: Array<{ id: string; name: string; city: string; category: string; publish: boolean; serpapi_verified?: boolean }>;
  transfers: Array<{ id: string; airport: string; zone: string; status: string }>;
};
const mode = process.argv[2] ?? '--dry-run';
if (!['--dry-run', '--apply', '--rollback'].includes(mode)) throw new Error('Invalid import mode');
if (seed.places.length < 80 || seed.transfers.length !== 46 ||
    new Set(seed.places.map(({ id }) => id)).size !== seed.places.length ||
    new Set(seed.transfers.map(({ id }) => id)).size !== seed.transfers.length ||
    seed.places.some((row) => row.city !== 'krabi' || row.publish || row.serpapi_verified)) {
  throw new Error('Invalid staging file or evidence of publication');
}
const accommodations = seed.places.filter(({ category }) => category === 'accommodation');
const report = { mode, version: seed.version, places: seed.places.length, transfers: seed.transfers.length,
  accommodationCandidates: accommodations.length, externalRequests: 0 };
async function main() {
  if (mode === '--dry-run') return console.log(JSON.stringify(report));
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(databaseUrl).hostname)) {
    throw new Error('A local DATABASE_URL is required');
  }
  const sql = postgres(databaseUrl, { max: 1, onnotice() {} });
  try {
    await sql.begin(async (tx) => {
      if (mode === '--rollback') {
        // Keep any candidate that operations has reviewed, matched, or annotated.
        await tx`delete from catalog.accommodation_candidates
          where helm_id = any(${accommodations.map(({ id }) => id)}::text[])
          and source_record->>'importVersion' = ${seed.version}
          and identity_state = 'pending_verification' and google_property_token is null
          and evidence = '{}'::jsonb and last_checked_at is null`;
        await tx`delete from planner.thailand_expansion_seed where version = ${seed.version}`;
        return;
      }
      for (const [kind, rows] of [['place', seed.places], ['airport_transfer', seed.transfers]] as const) {
        for (const row of rows) {
          await tx`insert into planner.thailand_expansion_seed (version, kind, source_id, payload)
            values (${seed.version}, ${kind}, ${row.id}, ${JSON.stringify(row)}::text::jsonb)
            on conflict (version, kind, source_id) do update set payload = excluded.payload
            where thailand_expansion_seed.payload is distinct from excluded.payload`;
        }
      }
      for (const row of accommodations) {
        await tx`insert into catalog.accommodation_candidates (helm_id, destination_slug, source_name, source_record)
          values (${row.id}, 'krabi', ${row.name}, ${JSON.stringify({ ...row, importVersion: seed.version })}::text::jsonb)
          on conflict (helm_id) do update set source_record = excluded.source_record
          where (accommodation_candidates.source_record->>'importVersion' = ${seed.version}
            or (jsonb_typeof(accommodation_candidates.source_record) = 'string'
              and (accommodation_candidates.source_record #>> '{}') like ${'%"importVersion":"' + seed.version + '"%'}))
            and accommodation_candidates.identity_state = 'pending_verification'
            and accommodation_candidates.google_property_token is null
            and accommodation_candidates.evidence = '{}'::jsonb
            and accommodation_candidates.last_checked_at is null
            and accommodation_candidates.source_record is distinct from excluded.source_record`;
      }
    });
    console.log(JSON.stringify(report));
  } finally {
    await sql.end();
  }
}
void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Thailand staging import failed');
  process.exitCode = 1;
});
