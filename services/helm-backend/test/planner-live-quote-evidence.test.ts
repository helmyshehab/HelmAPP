/**
 * Shared quote evidence + durable provider-call accounting on disposable Postgres.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { hotelQuoteEvidenceKey } from '../src/modules/planner/domain/quotes/live-quote-keys.ts';
import { PlannerLiveQuoteEvidenceRepository } from '../src/modules/planner/infrastructure/planner-live-quote-evidence.repository.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;

async function applyMigrations(targetUrl: string) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const files = listPlainPostgresMigrationFiles(repoRoot);
  const client = postgres(targetUrl, { max: 1 });
  try {
    for (const file of files) {
      await client.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
  } finally {
    await client.end({ timeout: 1 });
  }
}

test('quote evidence reuse, key isolation, expiry, and capacity races', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_live_ev_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
  let client: ReturnType<typeof postgres> | undefined;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    disposableUrl = u.toString();
    await applyMigrations(disposableUrl);
    client = postgres(disposableUrl, { max: 1 });
    const db = drizzle(client, { schema });
    const repo = new PlannerLiveQuoteEvidenceRepository(db as never);

    const keyA = hotelQuoteEvidenceKey({
      placeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      checkIn: '2027-03-16',
      checkOut: '2027-03-20',
      adults: 2,
      children: 0,
      currency: 'USD',
    });
    const keyB = hotelQuoteEvidenceKey({
      placeId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      checkIn: '2027-03-16',
      checkOut: '2027-03-20',
      adults: 2,
      children: 0,
      currency: 'USD',
    });

    await repo.putEvidence({
      quoteKey: keyA,
      provider: 'google_hotels',
      payload: { status: 'priced', totalMinor: 18600 },
      ttlMinutes: 30,
    });
    await repo.putEvidence({
      quoteKey: keyB,
      provider: 'google_hotels',
      payload: { status: 'priced', totalMinor: 22000 },
      ttlMinutes: 30,
    });

    const a = await repo.getFreshEvidence(keyA);
    const b = await repo.getFreshEvidence(keyB);
    assert.equal(a?.totalMinor, 18600);
    assert.equal(b?.totalMinor, 22000);

    // Expiry: backdate fetched_at and expires_at together (check: expires > fetched).
    await client`
      update planner.provider_quote_evidence
      set fetched_at = now() - interval '10 minutes',
          expires_at = now() - interval '1 minute'
      where quote_key = ${keyA}
    `;
    assert.equal(await repo.getFreshEvidence(keyA), null);

    const first = await repo.reserveCapacity({
      provider: 'google_hotels',
      units: 5,
      monthlyLimit: 5,
    });
    assert.ok(first);
    const race = await repo.reserveCapacity({
      provider: 'google_hotels',
      units: 1,
      monthlyLimit: 5,
    });
    assert.equal(race, null);

    await repo.consumeReservation({ reservationId: first!.reservationId, usedUnits: 2 });
    const afterRefundCapacity = await repo.reserveCapacity({
      provider: 'google_hotels',
      units: 3,
      monthlyLimit: 5,
    });
    assert.ok(afterRefundCapacity);
    await repo.refundReservation(afterRefundCapacity!.reservationId);

    let fetches = 0;
    const dedupeKey = 'hotel|dedupe-test';
    const [one, two] = await Promise.all([
      repo.getOrFetchEvidence(
        dedupeKey,
        async () => {
          fetches += 1;
          await new Promise((r) => setTimeout(r, 30));
          return { status: 'priced', totalMinor: 1 };
        },
        { provider: 'google_hotels', ttlMinutes: 10 },
      ),
      repo.getOrFetchEvidence(
        dedupeKey,
        async () => {
          fetches += 1;
          return { status: 'priced', totalMinor: 2 };
        },
        { provider: 'google_hotels', ttlMinutes: 10 },
      ),
    ]);
    assert.equal(fetches, 1);
    assert.deepEqual(one, two);
  } finally {
    await client?.end({ timeout: 1 });
    await adminSql.unsafe(`drop database if exists "${disposableDb}"`);
    await adminSql.end({ timeout: 1 });
  }
});
