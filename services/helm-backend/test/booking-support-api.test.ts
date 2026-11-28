/**
 * Booking support inbox — ownership, staff roles, idempotent sends, unread.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';

const SEEDED_DESTINATION_ID = '11111111-1111-1111-1111-111111111111';

type Json = Record<string, unknown>;

async function applyMigrationsAndSeed(targetUrl: string) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const files = listPlainPostgresMigrationFiles(repoRoot);
  const client = postgres(targetUrl, { max: 1 });
  try {
    for (const file of files) {
      const body = readFileSync(path.join(migrationsDir, file), 'utf8');
      await client.unsafe(body);
    }
    const seedBody = readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8');
    await client.unsafe(seedBody);
  } finally {
    await client.end({ timeout: 1 });
  }
}

async function httpJson(
  baseUrl: string,
  method: string,
  pathName: string,
  token?: string,
  body?: unknown,
): Promise<{ status: number; json: Json }> {
  const res = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: Json = {};
  if (text) {
    try {
      json = JSON.parse(text) as Json;
    } catch {
      json = { raw: text };
    }
  }
  return { status: res.status, json };
}

test('booking support inbox: ownership, unread, and idempotent send', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_support_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let nestDrizzleClient: { end: (opts?: object) => Promise<void> } | undefined;
  let primaryError: unknown;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    disposableUrl = u.toString();
    await applyMigrationsAndSeed(disposableUrl);

    process.env.NODE_ENV = 'test';
    process.env.AUTH_PROVIDER = 'mock';
    process.env.SUPABASE_JWT_SECRET = jwtSecret;
    process.env.SUPABASE_JWT_AUDIENCE = process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated';
    process.env.DATABASE_URL = disposableUrl;
    process.env.LOG_LEVEL = 'error';
    process.env.API_VERSION = 'v1';
    process.env.AI_PROVIDER = 'mock';
    process.env.PAYMENT_PROVIDER = 'mock';
    process.env.FLIGHT_PROVIDER = 'mock';
    process.env.STORAGE_PROVIDER = 'mock';
    process.env.NOTIFY_PROVIDER = 'console';

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import(
      '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
    );
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');

    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    nestDrizzleClient = nestApp.get(DRIZZLE) as unknown as {
      end: (opts?: object) => Promise<void>;
    };
    const fixtureSql = postgres(disposableUrl, { max: 1 });
    drizzle(fixtureSql, { schema });

    const travelerId = randomUUID();
    const otherId = randomUUID();
    const staffId = randomUUID();
    const travelerToken = await auth.issueAccessToken({
      userId: travelerId,
      email: `traveler-${travelerId.slice(0, 8)}@example.com`,
    });
    const otherToken = await auth.issueAccessToken({
      userId: otherId,
      email: `other-${otherId.slice(0, 8)}@example.com`,
    });
    const staffToken = await auth.issueAccessToken({
      userId: staffId,
      email: `staff-${staffId.slice(0, 8)}@example.com`,
    });

    assert.equal(
      (await httpJson(baseUrl, 'POST', '/v1/customer/profile/bootstrap', travelerToken)).status,
      200,
    );
    assert.equal(
      (await httpJson(baseUrl, 'POST', '/v1/customer/profile/bootstrap', otherToken)).status,
      200,
    );
    assert.equal(
      (await httpJson(baseUrl, 'POST', '/v1/customer/profile/bootstrap', staffToken)).status,
      200,
    );
    await fixtureSql.unsafe(
      'insert into identity.user_roles (user_id, role) values ($1::uuid, $2::identity.app_role)',
      [staffId, 'operator'],
    );

    const draft = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', travelerToken, {
      destinationId: SEEDED_DESTINATION_ID,
      title: 'Support inbox Ubud',
      clientRequestKey: `support-draft-${randomUUID()}`,
      constraints: {
        kind: 'ubud_trip_preview',
        version: 1,
        answers: {
          destination: 'ubud',
          travelerCount: 1,
          nights: 6,
          amenities: [],
          budgetEgp: 50000,
          lifestyle: 'culture',
        },
        selections: {
          flightId: 'economy-example',
          hotelSlug: 'ubud-village-hotel',
          includedActivitySlugs: ['ubud-sacred-monkey-forest'],
        },
        itinerary: {
          days: [
            { dayNumber: 1, stopSlugs: ['ubud-sacred-monkey-forest'] },
            { dayNumber: 2, stopSlugs: [] },
            { dayNumber: 3, stopSlugs: [] },
            { dayNumber: 4, stopSlugs: [] },
            { dayNumber: 5, stopSlugs: [] },
            { dayNumber: 6, stopSlugs: [] },
          ],
        },
      },
    });
    assert.equal(draft.status, 201, JSON.stringify(draft.json));
    const draftId = String(draft.json.id);
    const quote = await httpJson(baseUrl, 'POST', `/v1/trips/drafts/${draftId}/quote`, travelerToken, {});
    assert.equal(quote.status, 201, JSON.stringify(quote.json));
    const booking = await httpJson(baseUrl, 'POST', '/v1/trips/demo-bookings', travelerToken, {
      draftId,
      quoteId: quote.json.id,
    });
    assert.equal(booking.status, 201, JSON.stringify(booking.json));
    const bookingId = String(booking.json.id);

    assert.equal((await httpJson(baseUrl, 'GET', `/v1/support/threads/by-booking/${bookingId}`, travelerToken)).status, 404);
    assert.equal((await httpJson(baseUrl, 'GET', '/v1/support/threads')).status, 401);
    assert.equal((await httpJson(baseUrl, 'GET', '/v1/admin/support/threads', otherToken)).status, 403);

    const key = `msg-${randomUUID().replace(/-/g, '')}`;
    const first = await httpJson(
      baseUrl,
      'POST',
      `/v1/support/threads/by-booking/${bookingId}/messages`,
      travelerToken,
      { body: 'I need help with my airport transfer.', clientRequestKey: key },
    );
    assert.equal(first.status, 200, JSON.stringify(first.json));
    assert.equal((first.json.messages as Json[]).length, 1);
    assert.equal(first.json.staffHasUnread, true);
    assert.equal(first.json.travelerHasUnread, false);
    const threadId = String(first.json.id);

    const retry = await httpJson(
      baseUrl,
      'POST',
      `/v1/support/threads/by-booking/${bookingId}/messages`,
      travelerToken,
      { body: 'I need help with my airport transfer.', clientRequestKey: key },
    );
    assert.equal(retry.status, 200);
    assert.equal((retry.json.messages as Json[]).length, 1);
    assert.equal(retry.json.id, threadId);

    assert.equal(
      (await httpJson(baseUrl, 'GET', `/v1/support/threads/${threadId}`, otherToken)).status,
      404,
    );
    assert.equal(
      (await httpJson(
        baseUrl,
        'POST',
        `/v1/support/threads/by-booking/${bookingId}/messages`,
        otherToken,
        { body: 'intruder', clientRequestKey: `other-${randomUUID().replace(/-/g, '')}` },
      )).status,
      404,
    );

    const staffList = await httpJson(baseUrl, 'GET', '/v1/admin/support/threads', staffToken);
    assert.equal(staffList.status, 200);
    assert.ok((staffList.json.items as Json[]).some((item) => item.id === threadId && item.staffHasUnread === true));

    const staffOpen = await httpJson(baseUrl, 'GET', `/v1/admin/support/threads/${threadId}`, staffToken);
    assert.equal(staffOpen.status, 200);
    assert.equal(staffOpen.json.staffHasUnread, false);
    assert.equal(staffOpen.json.bookingId, bookingId);

    const staffKey = `staff-${randomUUID().replace(/-/g, '')}`;
    const reply = await httpJson(
      baseUrl,
      'POST',
      `/v1/admin/support/threads/${threadId}/messages`,
      staffToken,
      { body: 'Thanks — please confirm your arrival flight number.', clientRequestKey: staffKey },
    );
    assert.equal(reply.status, 200, JSON.stringify(reply.json));
    assert.equal((reply.json.messages as Json[]).length, 2);
    assert.equal(reply.json.travelerHasUnread, true);

    const travelerList = await httpJson(baseUrl, 'GET', '/v1/support/threads', travelerToken);
    assert.equal(travelerList.status, 200);
    const listed = (travelerList.json.items as Json[]).find((item) => item.id === threadId)!;
    assert.equal(listed.travelerHasUnread, true);

    const travelerOpen = await httpJson(baseUrl, 'GET', `/v1/support/threads/by-booking/${bookingId}`, travelerToken);
    assert.equal(travelerOpen.status, 200);
    assert.equal(travelerOpen.json.travelerHasUnread, false);
    assert.equal((travelerOpen.json.messages as Json[]).length, 2);

    await fixtureSql.end({ timeout: 1 });
  } catch (err) {
    primaryError = err;
  } finally {
    try {
      await nestDrizzleClient?.end?.({ timeout: 1 });
    } catch {
      // ignore
    }
    try {
      await app?.close();
    } catch {
      // ignore
    }
    try {
      await adminSql.unsafe(`drop database if exists "${disposableDb}" with (force)`);
    } catch {
      // ignore
    }
    await adminSql.end({ timeout: 1 });
  }

  if (primaryError) throw primaryError;
});
