/**
 * The Bali booking-kind migration keeps every existing booking kind and row unchanged.
 * Disposable Postgres database. Skips when DATABASE_URL is not set.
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
const BALI_MIGRATION = '20261219120000_bali_stay_mock_booking_kind.sql';
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';

test('Bali booking-kind migration preserves existing kinds and records', { timeout: 300_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const files = listPlainPostgresMigrationFiles(repoRoot);
  const baliIndex = files.indexOf(BALI_MIGRATION);
  assert.ok(baliIndex > 0, 'Bali migration is listed');
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_bali_kind_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let db: postgres.Sql | undefined;
  try {
    await admin.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const url = new URL(databaseUrl);
    url.pathname = `/${disposableDb}`;
    db = postgres(url.toString(), { max: 1, onnotice() {} });
    for (const file of files.slice(0, baliIndex)) await db.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
    await db.unsafe(readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8'));

    for (const [kind, paid] of [['ubud_demo', 'paid_in_full'], ['phuket_planner', 'deposit_paid'], ['thailand_combo', 'awaiting_payment']]) {
      await db`
        insert into bookings.demo_trip_bookings (
          user_id, draft_id, quote_id, title, quote_json, constraints_json, booking_kind, payment_status,
          total_minor, deposit_minor, balance_minor, amount_paid_minor
        ) values (
          ${CUSTOMER_ID}::uuid, ${randomUUID()}::uuid, ${randomUUID()}::uuid, ${'QA ' + kind},
          ${JSON.stringify({ source: kind, totalMinor: 100_000 })}::text::jsonb, ${JSON.stringify({ kind })}::text::jsonb,
          ${kind}, ${paid}, 100000, 50000, 50000, ${paid === 'awaiting_payment' ? 0 : 50000}
        )
      `;
    }
    await assert.rejects(
      db`insert into bookings.demo_trip_bookings (user_id, draft_id, quote_id, quote_json, constraints_json, booking_kind)
         values (${CUSTOMER_ID}::uuid, ${randomUUID()}::uuid, ${randomUUID()}::uuid, '{}', '{}', 'bali_stay_mock')`,
      (error: unknown) => (error as { code?: string }).code === '23514',
    );
    const snapshot = () => db!<{ row: string }[]>`
      select to_jsonb(b)::text as row from bookings.demo_trip_bookings b order by booking_kind
    `;
    const before = await snapshot();
    assert.equal(before.length, 3);

    await db.unsafe(readFileSync(path.join(migrationsDir, BALI_MIGRATION), 'utf8'));

    assert.deepEqual(await snapshot(), before);
    const [definition] = await db<{ def: string }[]>`
      select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'demo_trip_bookings_booking_kind_check'
    `;
    for (const kind of ['ubud_demo', 'phuket_planner', 'thailand_combo', 'bali_stay_mock']) {
      assert.ok(definition!.def.includes(`'${kind}'`), kind);
    }
    await db`insert into bookings.demo_trip_bookings (user_id, draft_id, quote_id, quote_json, constraints_json, booking_kind)
             values (${CUSTOMER_ID}::uuid, ${randomUUID()}::uuid, ${randomUUID()}::uuid, '{}', '{}', 'bali_stay_mock')`;
    await assert.rejects(
      db`insert into bookings.demo_trip_bookings (user_id, draft_id, quote_id, quote_json, constraints_json, booking_kind)
         values (${CUSTOMER_ID}::uuid, ${randomUUID()}::uuid, ${randomUUID()}::uuid, '{}', '{}', 'unknown_kind')`,
      (error: unknown) => (error as { code?: string }).code === '23514',
    );
    // Reapplying the migration is harmless.
    await db.unsafe(readFileSync(path.join(migrationsDir, BALI_MIGRATION), 'utf8'));
  } finally {
    await db?.end({ timeout: 1 });
    await admin.unsafe(`drop database if exists "${disposableDb}" with (force)`);
    await admin.end({ timeout: 1 });
  }
});
