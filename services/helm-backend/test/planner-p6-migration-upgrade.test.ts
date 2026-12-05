/**
 * Prompt 6: upgrade from Prompt 5 schema applies personalization migration.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;
const P6 = '20261206122000_planner_personalization.sql';
const P6_FOLLOW_ONS = [
  '20261207120000_planner_hardening.sql',
  '20261207130000_planner_preview_tokens.sql',
  '20261208120000_phuket_booking_payments.sql',
];

test('planner personalization migration upgrades from Prompt 5 base', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_p6_mig_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const files = listPlainPostgresMigrationFiles(repoRoot);
  assert.ok(files.includes(P6), 'Prompt 6 migration must be listed');
  for (const followOn of P6_FOLLOW_ONS) {
    assert.ok(files.includes(followOn), `${followOn} must be listed`);
  }
  const skip = new Set([P6, ...P6_FOLLOW_ONS]);
  const baseFiles = files.filter((f) => !skip.has(f));

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    const sql = postgres(u.toString(), { max: 1 });
    try {
      for (const file of baseFiles) {
        await sql.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
      }
      await sql.unsafe(readFileSync(path.join(migrationsDir, P6), 'utf8'));
      for (const followOn of P6_FOLLOW_ONS) {
        await sql.unsafe(readFileSync(path.join(migrationsDir, followOn), 'utf8'));
      }
      const cols = await sql`
        select column_name
        from information_schema.columns
        where table_schema = 'trips'
          and table_name = 'trip_drafts'
          and column_name in (
            'plan_version',
            'planner_source',
            'estimate_snapshot_id',
            'preview_session_id'
          )
        order by 1
      `;
      assert.deepEqual(
        cols.map((r) => r.column_name),
        ['estimate_snapshot_id', 'plan_version', 'planner_source', 'preview_session_id'],
      );
      const schemas = await sql`
        select 1 from information_schema.schemata where schema_name = 'planner'
      `;
      assert.equal(schemas.length, 1);
      const tokenTable = await sql`
        select 1 from information_schema.tables
        where table_schema = 'planner' and table_name = 'preview_session_tokens'
      `;
      assert.equal(tokenTable.length, 1);
    } finally {
      await sql.end({ timeout: 1 });
    }
  } finally {
    try {
      await adminSql.unsafe(`drop database if exists "${disposableDb}" with (force)`);
    } finally {
      await adminSql.end({ timeout: 1 });
    }
  }
});
