import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from './plain-postgres-migrations.ts';

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('no DATABASE_URL');
    process.exit(2);
  }

  const admin = postgres(databaseUrl, { max: 1 });
  const name = `helm_mig_replay_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const files = listPlainPostgresMigrationFiles(repoRoot);
  const target = '20261208140000_planner_live_quote_evidence.sql';

  try {
    await admin.unsafe(`create database "${name}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${name}`;
    const client = postgres(u.toString(), { max: 1 });
    try {
      for (const file of files) {
        await client.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
      }
      await client.unsafe(readFileSync(path.join(migrationsDir, target), 'utf8'));
      await client.unsafe(readFileSync(path.join(migrationsDir, target), 'utf8'));
      const tables = await client`
        select tablename
        from pg_tables
        where schemaname = 'planner'
          and tablename in (
            'provider_quote_evidence',
            'provider_call_counters',
            'live_search_sessions'
          )
        order by 1
      `;
      console.log(`migration_replay_ok tables=${tables.map((r) => r.tablename).join(',')}`);
    } finally {
      await client.end({ timeout: 1 });
    }
  } finally {
    await admin.unsafe(`drop database if exists "${name}"`);
    await admin.end({ timeout: 1 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
