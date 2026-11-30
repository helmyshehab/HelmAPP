/**
 * Trip drafts API — real Nest HTTP against disposable Postgres.
 *
 * A creates/lists/opens/edits a draft. B cannot see it; B's GET/PATCH are 404
 * and leave A's row unchanged. Missing bearer returns 401.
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
import { sql } from 'drizzle-orm';
import * as schema from '../src/infrastructure/adapters/drizzle/schema.ts';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret =
  process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';

const SEEDED_DESTINATION_ID = '11111111-1111-1111-1111-111111111111';

type Json = Record<string, unknown>;

async function applyMigrationsAndSeed(targetUrl: string, seed: boolean) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const files = listPlainPostgresMigrationFiles(repoRoot);
  const client = postgres(targetUrl, { max: 1 });
  try {
    for (const file of files) {
      const body = readFileSync(path.join(migrationsDir, file), 'utf8');
      await client.unsafe(body);
    }
    if (seed) {
      const seedBody = readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8');
      await client.unsafe(seedBody);
    }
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

test('trip drafts: private CRUD, current quotes, and idempotent simulated bookings', async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }

  const adminSql = postgres(databaseUrl, { max: 1 });
  const disposableDb = `helm_trip_drafts_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let disposableUrl = '';
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let fixtureSql: ReturnType<typeof postgres> | undefined;
  let nestDrizzleClient: { end: (opts?: object) => Promise<void> } | undefined;
  let primaryError: unknown;

  try {
    await adminSql.unsafe(`create database "${disposableDb}"`);
    const u = new URL(databaseUrl);
    u.pathname = `/${disposableDb}`;
    disposableUrl = u.toString();

    await applyMigrationsAndSeed(disposableUrl, true);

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

    fixtureSql = postgres(disposableUrl, { max: 1 });
    const fixtureDb = drizzle(fixtureSql, { schema });

    const userA = randomUUID();
    const userB = randomUUID();
    const tokenA = await auth.issueAccessToken({
      userId: userA,
      email: `a-${userA.slice(0, 8)}@example.com`,
    });
    const tokenB = await auth.issueAccessToken({
      userId: userB,
      email: `b-${userB.slice(0, 8)}@example.com`,
    });

    const bootA = await httpJson(baseUrl, 'POST', '/v1/customer/profile/bootstrap', tokenA);
    assert.equal(bootA.status, 200, JSON.stringify(bootA.json));
    const bootB = await httpJson(baseUrl, 'POST', '/v1/customer/profile/bootstrap', tokenB);
    assert.equal(bootB.status, 200, JSON.stringify(bootB.json));

    const noToken = await httpJson(baseUrl, 'GET', '/v1/trips/drafts');
    assert.equal(noToken.status, 401);

    const created = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', tokenA, {
      destinationId: SEEDED_DESTINATION_ID,
      title: 'Cairo weekend',
      constraints: { party: 2, pace: 'relaxed', budget: { currency: 'EGP', max: 15000 } },
    });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    assert.equal(created.json.status, 'draft');
    assert.equal(created.json.title, 'Cairo weekend');
    assert.equal(created.json.destinationId, SEEDED_DESTINATION_ID);
    assert.equal(typeof created.json.id, 'string');
    const draftId = String(created.json.id);
    const constraints = created.json.constraints as Record<string, unknown>;
    assert.equal(constraints.party, 2);

    const listA = await httpJson(baseUrl, 'GET', '/v1/trips/drafts', tokenA);
    assert.equal(listA.status, 200, JSON.stringify(listA.json));
    const itemsA = listA.json.items as Json[];
    assert.equal(itemsA.length, 1);
    assert.equal(itemsA[0]?.id, draftId);

    const getA = await httpJson(baseUrl, 'GET', `/v1/trips/drafts/${draftId}`, tokenA);
    assert.equal(getA.status, 200, JSON.stringify(getA.json));
    assert.equal(getA.json.title, 'Cairo weekend');

    const patched = await httpJson(baseUrl, 'PATCH', `/v1/trips/drafts/${draftId}`, tokenA, {
      title: 'Istanbul long weekend',
      constraints: { party: 3, pace: 'busy' },
    });
    assert.equal(patched.status, 200, JSON.stringify(patched.json));
    assert.equal(patched.json.title, 'Istanbul long weekend');
    assert.equal(patched.json.destinationId, SEEDED_DESTINATION_ID);
    assert.equal(patched.json.status, 'draft');
    const patchedConstraints = patched.json.constraints as Record<string, unknown>;
    assert.equal(patchedConstraints.party, 3);
    assert.equal(patchedConstraints.pace, 'busy');
    assert.equal(patchedConstraints.budget, undefined);

    // Explicit null clears nullable fields; omitted constraints are preserved.
    const cleared = await httpJson(baseUrl, 'PATCH', `/v1/trips/drafts/${draftId}`, tokenA, {
      title: null,
      destinationId: null,
    });
    assert.equal(cleared.status, 200, JSON.stringify(cleared.json));
    assert.equal(cleared.json.title, null);
    assert.equal(cleared.json.destinationId, null);
    assert.equal(cleared.json.status, 'draft');
    const clearedConstraints = cleared.json.constraints as Record<string, unknown>;
    assert.equal(clearedConstraints.party, 3);
    assert.equal(clearedConstraints.pace, 'busy');
    assert.deepEqual(clearedConstraints, { party: 3, pace: 'busy' });

    const listB = await httpJson(baseUrl, 'GET', '/v1/trips/drafts', tokenB);
    assert.equal(listB.status, 200, JSON.stringify(listB.json));
    const itemsB = listB.json.items as Json[];
    assert.equal(itemsB.length, 0);

    const getB = await httpJson(baseUrl, 'GET', `/v1/trips/drafts/${draftId}`, tokenB);
    assert.equal(getB.status, 404);

    const beforeDenied = await fixtureDb.execute(sql`
      select title, constraints_json::text as constraints, destination_id::text as destination_id
      from trips.trip_drafts
      where id = ${draftId}::uuid
    `);
    const beforeRow = (Array.isArray(beforeDenied) ? beforeDenied : [])[0] as
      | { title?: string | null; constraints?: string; destination_id?: string | null }
      | undefined;
    assert.ok(beforeRow);
    assert.equal(beforeRow.title, null);
    assert.equal(beforeRow.destination_id, null);

    const patchB = await httpJson(baseUrl, 'PATCH', `/v1/trips/drafts/${draftId}`, tokenB, {
      title: 'Hijacked title',
      constraints: { party: 99 },
    });
    assert.equal(patchB.status, 404);

    const afterDenied = await fixtureDb.execute(sql`
      select title, constraints_json::text as constraints, destination_id::text as destination_id
      from trips.trip_drafts
      where id = ${draftId}::uuid
    `);
    const afterRow = (Array.isArray(afterDenied) ? afterDenied : [])[0] as
      | { title?: string | null; constraints?: string; destination_id?: string | null }
      | undefined;
    assert.ok(afterRow);
    assert.equal(afterRow.title, beforeRow.title);
    assert.equal(afterRow.constraints, beforeRow.constraints);
    assert.equal(afterRow.destination_id, beforeRow.destination_id);

    const getAAgain = await httpJson(baseUrl, 'GET', `/v1/trips/drafts/${draftId}`, tokenA);
    assert.equal(getAAgain.status, 200);
    assert.equal(getAAgain.json.title, null);
    assert.equal(getAAgain.json.destinationId, null);
    assert.deepEqual(getAAgain.json.constraints, { party: 3, pace: 'busy' });

    // Owner-scoped create idempotency: same clientRequestKey returns original id.
    const idempotencyKey = `create-key-${randomUUID()}`;
    const firstKeyed = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', tokenA, {
      title: 'Idempotent draft',
      constraints: { party: 2 },
      clientRequestKey: idempotencyKey,
    });
    assert.equal(firstKeyed.status, 201, JSON.stringify(firstKeyed.json));
    const keyedId = String(firstKeyed.json.id);

    const replayKeyed = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', tokenA, {
      title: 'Should not create another',
      constraints: { party: 99 },
      clientRequestKey: idempotencyKey,
    });
    assert.equal(replayKeyed.status, 201, JSON.stringify(replayKeyed.json));
    assert.equal(replayKeyed.json.id, keyedId);
    assert.equal(replayKeyed.json.title, 'Idempotent draft');
    assert.deepEqual(replayKeyed.json.constraints, { party: 2 });

    const listAfterReplay = await httpJson(baseUrl, 'GET', '/v1/trips/drafts', tokenA);
    assert.equal(listAfterReplay.status, 200);
    const keyedMatches = (listAfterReplay.json.items as Json[]).filter(
      (item) => item.id === keyedId,
    );
    assert.equal(keyedMatches.length, 1);

    // Keys are owner-scoped: B can reuse the same key without colliding.
    const bKeyed = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', tokenB, {
      title: 'B keyed draft',
      clientRequestKey: idempotencyKey,
    });
    assert.equal(bKeyed.status, 201, JSON.stringify(bKeyed.json));
    assert.notEqual(bKeyed.json.id, keyedId);

    // Soft-delete: owner can delete; cross-owner is 404; list excludes deleted.
    const deletable = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', tokenA, {
      title: 'Deletable journey',
      constraints: { party: 1 },
    });
    assert.equal(deletable.status, 201, JSON.stringify(deletable.json));
    const deletableId = String(deletable.json.id);
    const deleteDenied = await httpJson(
      baseUrl,
      'DELETE',
      `/v1/trips/drafts/${deletableId}`,
      tokenB,
    );
    assert.equal(deleteDenied.status, 404);
    const deleteOk = await httpJson(
      baseUrl,
      'DELETE',
      `/v1/trips/drafts/${deletableId}`,
      tokenA,
    );
    assert.equal(deleteOk.status, 204, JSON.stringify(deleteOk.json));
    assert.equal(
      (await httpJson(baseUrl, 'GET', `/v1/trips/drafts/${deletableId}`, tokenA)).status,
      404,
    );
    const listAfterDelete = await httpJson(baseUrl, 'GET', '/v1/trips/drafts', tokenA);
    assert.equal(listAfterDelete.status, 200);
    assert.equal(
      (listAfterDelete.json.items as Json[]).some((item) => item.id === deletableId),
      false,
    );
    // Idempotent owner retry after soft-delete.
    assert.equal(
      (await httpJson(baseUrl, 'DELETE', `/v1/trips/drafts/${deletableId}`, tokenA)).status,
      204,
    );

    // Submitted unpaid request does not block Build soft-delete; request remains.
    const unpaidDraft = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', tokenA, {
      title: 'Submitted unpaid journey',
      constraints: {
        kind: 'ubud_trip_preview',
        version: 1,
        answers: {
          budgetEgp: 85000,
          destination: 'ubud',
          travelerCount: 2,
          lifestyle: 'culture',
          nights: 2,
          amenities: ['Pool'],
        },
        selections: {
          flightId: 'economy-example',
          hotelSlug: 'ubud-village-hotel',
          includedActivitySlugs: ['ubud-sacred-monkey-forest'],
        },
        itinerary: {
          days: [
            { dayNumber: 1, stopSlugs: ['ubud-sacred-monkey-forest', 'ubud-moksa'] },
            { dayNumber: 2, stopSlugs: ['ubud-moksa'] },
          ],
        },
      },
    });
    assert.equal(unpaidDraft.status, 201, JSON.stringify(unpaidDraft.json));
    const unpaidId = String(unpaidDraft.json.id);
    const submitted = await httpJson(baseUrl, 'POST', '/v1/trips/requests', tokenA, {
      draftId: unpaidId,
    });
    assert.equal(submitted.status, 201, JSON.stringify(submitted.json));
    const unpaidRequestId = String(submitted.json.id);
    const deleteUnpaid = await httpJson(
      baseUrl,
      'DELETE',
      `/v1/trips/drafts/${unpaidId}`,
      tokenA,
    );
    assert.equal(deleteUnpaid.status, 204, JSON.stringify(deleteUnpaid.json));
    assert.equal(
      (await httpJson(baseUrl, 'GET', `/v1/trips/drafts/${unpaidId}`, tokenA)).status,
      404,
    );
    const listAfterUnpaidDelete = await httpJson(baseUrl, 'GET', '/v1/trips/drafts', tokenA);
    assert.equal(listAfterUnpaidDelete.status, 200);
    assert.equal(
      (listAfterUnpaidDelete.json.items as Json[]).some((item) => item.id === unpaidId),
      false,
    );
    const requestAfterDelete = await httpJson(
      baseUrl,
      'GET',
      `/v1/trips/requests/${unpaidRequestId}`,
      tokenA,
    );
    assert.equal(requestAfterDelete.status, 200, JSON.stringify(requestAfterDelete.json));
    assert.equal(requestAfterDelete.json.id, unpaidRequestId);
    assert.equal(requestAfterDelete.json.draftId, unpaidId);
    assert.equal(requestAfterDelete.json.status, 'submitted');
    // Soft-deleted draft cannot be re-submitted; existing request is returned.
    const resubmit = await httpJson(baseUrl, 'POST', '/v1/trips/requests', tokenA, {
      draftId: unpaidId,
    });
    assert.equal(resubmit.status, 201, JSON.stringify(resubmit.json));
    assert.equal(resubmit.json.id, unpaidRequestId);

    const quoteConstraints = {
      kind: 'ubud_trip_preview',
      version: 1,
      answers: { destination: 'ubud', travelerCount: 2, nights: 2 },
      selections: {
        flightId: 'economy-example',
        hotelSlug: 'ubud-komaneka-bisma',
        includedActivitySlugs: ['ubud-tirta-empul'],
      },
      itinerary: {
        days: [
          { dayNumber: 1, stopSlugs: ['ubud-tirta-empul'] },
          { dayNumber: 2, stopSlugs: [] },
        ],
      },
      totalEgp: 1,
    };
    const quoteDraft = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', tokenA, {
      constraints: quoteConstraints,
    });
    assert.equal(quoteDraft.status, 201, JSON.stringify(quoteDraft.json));
    const quoteDraftPath = `/v1/trips/drafts/${quoteDraft.json.id}`;
    const quotePath = `${quoteDraftPath}/quote`;
    assert.equal((await httpJson(baseUrl, 'GET', quotePath, tokenA)).status, 404);
    const { status, json: quote } = await httpJson(baseUrl, 'POST', quotePath, tokenA);
    assert.equal(status, 201, JSON.stringify(quote));
    assert.equal(quote.draftId, quoteDraft.json.id);
    assert.equal(quote.currency, 'EGP');
    assert.equal(quote.source, 'demo');
    assert.equal(quote.flightTotalEgp, 37000);
    assert.equal(quote.lodgingTotalEgp, 19600);
    assert.equal(quote.activitiesTotalEgp, 800);
    assert.equal(quote.transferTotalEgp, 1500);
    assert.equal(quote.totalEgp, 58900);
    assert.equal(Date.parse(String(quote.expiresAt)) - Date.parse(String(quote.createdAt)), 30 * 60 * 1000);
    assert.deepEqual(await httpJson(baseUrl, 'GET', quotePath, tokenA), { status: 200, json: quote });
    assert.equal((await httpJson(baseUrl, 'GET', quotePath, tokenB)).status, 404);
    assert.equal((await httpJson(baseUrl, 'POST', quotePath, tokenB)).status, 404);
    assert.equal((await httpJson(baseUrl, 'POST', quotePath)).status, 401);

    const update = await httpJson(baseUrl, 'PATCH', quoteDraftPath, tokenA, {
      constraints: {
        ...quoteConstraints,
        answers: { ...quoteConstraints.answers, travelerCount: 3 },
      },
    });
    assert.equal(update.status, 200);
    assert.equal((await httpJson(baseUrl, 'GET', quotePath, tokenA)).status, 404);
    const mismatched = await httpJson(baseUrl, 'POST', quotePath, tokenA, {
      expectedConstraints: quoteConstraints,
    });
    assert.equal(mismatched.status, 409);
    assert.equal((await httpJson(baseUrl, 'GET', quotePath, tokenA)).status, 404);
    const repriced = await httpJson(baseUrl, 'POST', quotePath, tokenA);
    assert.equal(repriced.status, 201, JSON.stringify(repriced.json));
    assert.notEqual(repriced.json.id, quote.id);
    assert.equal(repriced.json.totalEgp, 77800);

    await fixtureSql.unsafe(
      `update trips.trip_draft_quotes
       set created_at = now() - interval '31 minutes', expires_at = now() - interval '1 minute'
       where draft_id = $1::uuid`,
      [String(quoteDraft.json.id)],
    );
    assert.equal((await httpJson(baseUrl, 'GET', quotePath, tokenA)).status, 404);
    const bookingPath = '/v1/trips/demo-bookings';
    const bookingBody = (quoteId: unknown) => ({ draftId: quoteDraft.json.id, quoteId });
    const expiredBooking = await httpJson(baseUrl, 'POST', bookingPath, tokenA, bookingBody(repriced.json.id));
    assert.equal(expiredBooking.status, 409);

    const invalidUpdate = await httpJson(baseUrl, 'PATCH', quoteDraftPath, tokenA, {
      constraints: {
        ...quoteConstraints,
        selections: {
          ...quoteConstraints.selections,
          includedActivitySlugs: ['ubud-balinese-cooking-class'],
        },
      },
    });
    assert.equal(invalidUpdate.status, 200);
    assert.equal((await httpJson(baseUrl, 'POST', quotePath, tokenA)).status, 400);

    const race = await Promise.all([
      httpJson(baseUrl, 'PATCH', quoteDraftPath, tokenA, { constraints: quoteConstraints }),
      httpJson(baseUrl, 'POST', quotePath, tokenA),
    ]);
    assert.equal(race[0]?.status, 200);
    if (race[1]?.status === 201) {
      assert.equal(race[1].json.totalEgp, 58900);
      assert.deepEqual(await httpJson(baseUrl, 'GET', quotePath, tokenA), {
        status: 200,
        json: race[1].json,
      });
    } else {
      assert.equal(race[1]?.status, 400);
      assert.equal((await httpJson(baseUrl, 'GET', quotePath, tokenA)).status, 404);
    }

    const checkoutQuote = await httpJson(baseUrl, 'POST', quotePath, tokenA);
    assert.equal(checkoutQuote.status, 201, JSON.stringify(checkoutQuote.json));
    const checkout = bookingBody(checkoutQuote.json.id);
    const replacedBooking = await httpJson(baseUrl, 'POST', bookingPath, tokenA, bookingBody(quote.id));
    assert.equal(replacedBooking.status, 409);
    assert.equal((await httpJson(baseUrl, 'POST', bookingPath, tokenB, checkout)).status, 404);
    assert.equal((await httpJson(baseUrl, 'POST', bookingPath, undefined, checkout)).status, 401);
    assert.equal((await httpJson(baseUrl, 'GET', bookingPath)).status, 401);

    const [first, retry] = await Promise.all([
      httpJson(baseUrl, 'POST', bookingPath, tokenA, checkout),
      httpJson(baseUrl, 'POST', bookingPath, tokenA, checkout),
    ]);
    assert.equal(first.status, 201, JSON.stringify(first.json));
    assert.deepEqual(retry, first);
    assert.equal(first.json.status, 'pending_confirmation');
    assert.deepEqual(first.json.quote, checkoutQuote.json);
    assert.deepEqual(first.json.constraints, quoteConstraints);

    const editAfterCheckout = await httpJson(baseUrl, 'PATCH', quoteDraftPath, tokenA, {
      constraints: { ...quoteConstraints, answers: { ...quoteConstraints.answers, travelerCount: 4 } },
    });
    assert.equal(editAfterCheckout.status, 200);
    assert.deepEqual(await httpJson(baseUrl, 'POST', bookingPath, tokenA, checkout), first);
    assert.deepEqual(await httpJson(baseUrl, 'GET', bookingPath, tokenA), {
      status: 200, json: { items: [first.json] },
    });
    assert.deepEqual(await httpJson(baseUrl, 'GET', bookingPath, tokenB), {
      status: 200, json: { items: [] },
    });

    const staffListPath = '/v1/admin/trips/demo-bookings';
    const services = first.json.services as Json[];
    assert.deepEqual(
      services.map((service) => service.kind),
      ['flights', 'stay', 'activity', 'transfers'],
    );
    const flightsService = services.find((service) => service.kind === 'flights')!;
    const stayService = services.find((service) => service.kind === 'stay')!;
    const activityService = services.find((service) => service.kind === 'activity')!;
    const transferService = services.find((service) => service.kind === 'transfers')!;
    const staffPath = (serviceId: unknown) =>
      `/v1/admin/trips/demo-bookings/${first.json.id}/services/${serviceId}`;
    assert.equal((await httpJson(baseUrl, 'GET', staffListPath)).status, 401);
    assert.equal((await httpJson(baseUrl, 'GET', staffListPath, tokenA)).status, 403);
    assert.equal((await httpJson(baseUrl, 'PATCH', staffPath(flightsService.id), undefined, {
      status: 'confirmed',
      details: {
        airline: 'Demo Air',
        flightNumber: 'DA100',
        departureAt: '2026-12-01T08:00:00.000Z',
        arrivalAt: '2026-12-01T20:00:00.000Z',
        bookingReference: 'FLIGHT-1',
      },
    })).status, 401);
    assert.equal((await httpJson(baseUrl, 'PATCH', staffPath(flightsService.id), tokenA, {
      status: 'confirmed',
      details: {
        airline: 'Demo Air',
        flightNumber: 'DA100',
        departureAt: '2026-12-01T08:00:00.000Z',
        arrivalAt: '2026-12-01T20:00:00.000Z',
        bookingReference: 'FLIGHT-1',
      },
    })).status, 403);
    await fixtureSql.unsafe(
      'insert into identity.user_roles (user_id, role) values ($1::uuid, $2::identity.app_role)',
      [userB, 'operator'],
    );
    const recent = await httpJson(baseUrl, 'GET', staffListPath, tokenB);
    assert.equal(recent.status, 200);
    assert.ok((recent.json.items as Json[]).some((item) => item.id === first.json.id));
    const byId = await httpJson(baseUrl, 'GET', `${staffListPath}?id=${first.json.id}`, tokenB);
    assert.equal(byId.status, 200);
    assert.equal((byId.json.items as Json[]).length, 1);
    assert.equal((await httpJson(baseUrl, 'GET', `${staffListPath}?id=invalid`, tokenB)).status, 400);

    const flightDetails = {
      airline: 'Demo Air',
      flightNumber: 'DA100',
      departureAt: '2026-12-01T08:00:00.000Z',
      arrivalAt: '2026-12-01T20:00:00.000Z',
      bookingReference: 'FLIGHT-1',
    };
    const travelerDocumentPath = `${bookingPath}/${first.json.id}/services/${flightsService.id}/document`;
    const staffDocumentPath = `${staffPath(flightsService.id)}/document`;
    const voucher = new FormData();
    voucher.append('file', new Blob(['%PDF-1.4\nTest voucher'], { type: 'application/pdf' }), 'ticket.pdf');
    const upload = await fetch(`${baseUrl}${staffDocumentPath}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: voucher,
    });
    assert.equal(upload.status, 201);
    assert.equal((await httpJson(baseUrl, 'GET', staffDocumentPath, tokenB)).status, 200);
    assert.equal((await httpJson(baseUrl, 'GET', travelerDocumentPath, tokenA)).status, 404);

    const ownerBeforeConfirmation = await httpJson(baseUrl, 'GET', bookingPath, tokenA);
    assert.equal(ownerBeforeConfirmation.status, 200);
    const pending = ((ownerBeforeConfirmation.json.items as Json[])[0]!.services as Json[])
      .find((service) => service.id === flightsService.id)!;
    assert.equal(pending.status, 'pending');
    assert.deepEqual(pending.document, { available: false, fileName: null, contentType: null });

    const flights = await httpJson(baseUrl, 'PATCH', staffPath(flightsService.id), tokenB, {
      status: 'confirmed',
      details: flightDetails,
    });
    assert.equal(flights.status, 200, JSON.stringify(flights.json));
    assert.equal(flights.json.status, 'pending_confirmation');
    const ownerAfterConfirmation = await httpJson(baseUrl, 'GET', `${bookingPath}/${first.json.id}`, tokenA);
    assert.equal(ownerAfterConfirmation.status, 200);
    const released = (ownerAfterConfirmation.json.services as Json[])
      .find((service) => service.id === flightsService.id)!;
    assert.deepEqual(released.details, flightDetails);
    assert.deepEqual(released.document, { available: true, fileName: 'ticket.pdf', contentType: 'application/pdf' });
    assert.equal(ownerAfterConfirmation.json.status, 'pending_confirmation');
    assert.equal((await httpJson(baseUrl, 'GET', travelerDocumentPath, tokenA)).status, 200);
    const flightsRetry = await httpJson(baseUrl, 'PATCH', staffPath(flightsService.id), tokenB, {
      status: 'confirmed',
      details: flightDetails,
    });
    assert.equal(flightsRetry.status, 200);
    const flightsServices = flights.json.services as Json[];
    const flightsRetryServices = flightsRetry.json.services as Json[];
    const confirmedFlight = flightsServices.find((service) => service.id === flightsService.id)!;
    const retriedFlight = flightsRetryServices.find((service) => service.id === flightsService.id)!;
    assert.equal(retriedFlight.confirmedAt, confirmedFlight.confirmedAt);

    const reopen = await httpJson(baseUrl, 'PATCH', staffPath(flightsService.id), tokenB, {
      status: 'pending',
    });
    assert.equal(reopen.status, 200);
    const reopened = await httpJson(baseUrl, 'GET', `${bookingPath}/${first.json.id}`, tokenA);
    const hidden = (reopened.json.services as Json[]).find((service) => service.id === flightsService.id)!;
    assert.deepEqual(hidden.details, {});
    assert.deepEqual(hidden.document, { available: false, fileName: null, contentType: null });
    assert.equal((await httpJson(baseUrl, 'GET', travelerDocumentPath, tokenA)).status, 404);
    assert.equal((await httpJson(baseUrl, 'GET', staffDocumentPath, tokenB)).status, 200);
    assert.equal((await httpJson(baseUrl, 'PATCH', staffPath(flightsService.id), tokenB, {
      status: 'confirmed',
      details: flightDetails,
    })).status, 200);

    const ownerDocDenied = await httpJson(
      baseUrl,
      'GET',
      `/v1/trips/demo-bookings/${first.json.id}/services/${flightsService.id}/document`,
      tokenB,
    );
    assert.equal(ownerDocDenied.status, 404);

    const attentionMissing = await httpJson(
      baseUrl,
      'PATCH',
      staffPath(transferService.id),
      tokenB,
      { status: 'needs_attention' },
    );
    assert.equal(attentionMissing.status, 400);
    const attention = await httpJson(baseUrl, 'PATCH', staffPath(transferService.id), tokenB, {
      status: 'needs_attention',
      attentionNote: 'Please confirm your arrival flight number for airport pickup.',
    });
    assert.equal(attention.status, 200, JSON.stringify(attention.json));
    assert.equal(attention.json.status, 'pending_confirmation');
    const ownerAttention = await httpJson(baseUrl, 'GET', `${bookingPath}/${first.json.id}`, tokenA);
    assert.equal(ownerAttention.status, 200);
    assert.equal(ownerAttention.json.status, 'pending_confirmation');
    const transferAttention = (ownerAttention.json.services as Json[])
      .find((service) => service.id === transferService.id)!;
    assert.equal(transferAttention.status, 'needs_attention');
    assert.equal(
      transferAttention.attentionNote,
      'Please confirm your arrival flight number for airport pickup.',
    );
    assert.deepEqual(transferAttention.details, {});

    const remaining = await Promise.all([
      httpJson(baseUrl, 'PATCH', staffPath(stayService.id), tokenB, {
        status: 'confirmed',
        details: {
          property: 'Komaneka',
          room: 'Garden villa',
          checkInAt: '2026-12-01T14:00:00.000Z',
          checkOutAt: '2026-12-03T11:00:00.000Z',
          reservationReference: 'STAY-1',
        },
      }),
      httpJson(baseUrl, 'PATCH', staffPath(activityService.id), tokenB, {
        status: 'confirmed',
        details: {
          activityName: 'Tirta Empul',
          time: '09:00',
          meetingPoint: 'Hotel lobby',
          provider: 'Ubud Guides',
        },
      }),
      httpJson(baseUrl, 'PATCH', staffPath(transferService.id), tokenB, {
        status: 'confirmed',
        details: {
          pickup: 'DPS airport',
          dropoff: 'Hotel',
          pickupAt: '2026-12-01T21:00:00.000Z',
          providerContact: '+62-000',
          confirmationReference: 'XFER-1',
        },
      }),
    ]);
    for (const result of remaining) assert.equal(result.status, 200, JSON.stringify(result.json));
    const updatedBookings = await httpJson(baseUrl, 'GET', bookingPath, tokenA);
    const confirmed = (updatedBookings.json.items as Json[])[0]!;
    assert.equal(confirmed.status, 'confirmed');
    const confirmedServices = confirmed.services as Json[];
    assert.ok(confirmedServices.every((service) => service.status === 'confirmed'));
    assert.ok(confirmedServices.every(({ confirmedAt }) => typeof confirmedAt === 'string'));
    assert.ok(confirmedServices.every((service) => !('confirmedBy' in service)));

    await fixtureSql.unsafe(
      "update bookings.demo_trip_bookings set quote_json = quote_json - 'transferTotalEgp' where id = $1::uuid",
      [String(first.json.id)],
    );
    const legacy = await httpJson(baseUrl, 'GET', bookingPath, tokenA);
    assert.equal(legacy.status, 200);
    const legacyQuote = (legacy.json.items as Json[])[0]!.quote as Json;
    assert.equal(legacyQuote.transferTotalEgp, 0);
    assert.equal(legacyQuote.totalEgp, checkoutQuote.json.totalEgp);

    assert.equal(
      (await httpJson(baseUrl, 'GET', `/v1/trips/demo-bookings/${first.json.id}`, tokenB)).status,
      404,
    );

    // Protected: booking linked to a draft blocks delete with 409.
    // Kept after list assertions so an extra booking does not disturb them.
    const protectedDraft = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', tokenA, {
      title: 'Booked journey',
      constraints: {
        kind: 'ubud_trip_preview',
        version: 1,
        answers: { destination: 'ubud', travelerCount: 1, nights: 1 },
        selections: {
          flightId: 'economy-example',
          hotelSlug: 'ubud-village-hotel',
          includedActivitySlugs: [],
        },
        itinerary: { days: [{ dayNumber: 1, stopSlugs: [] }] },
      },
    });
    assert.equal(protectedDraft.status, 201, JSON.stringify(protectedDraft.json));
    const protectedId = String(protectedDraft.json.id);
    const protectedQuote = await httpJson(
      baseUrl,
      'POST',
      `/v1/trips/drafts/${protectedId}/quote`,
      tokenA,
    );
    assert.equal(protectedQuote.status, 201, JSON.stringify(protectedQuote.json));
    const protectedBooking = await httpJson(baseUrl, 'POST', '/v1/trips/demo-bookings', tokenA, {
      draftId: protectedId,
      quoteId: protectedQuote.json.id,
    });
    assert.equal(protectedBooking.status, 201, JSON.stringify(protectedBooking.json));
    const protectedDelete = await httpJson(
      baseUrl,
      'DELETE',
      `/v1/trips/drafts/${protectedId}`,
      tokenA,
    );
    assert.equal(protectedDelete.status, 409, JSON.stringify(protectedDelete.json));
    assert.match(
      String(protectedDelete.json.detail ?? ''),
      /paid booking/i,
    );
    assert.equal(
      (await httpJson(baseUrl, 'GET', `/v1/trips/drafts/${protectedId}`, tokenA)).status,
      200,
    );

    // Concurrent payment vs delete: booking wins → delete 409; delete wins → checkout 404.
    const raceDraft = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', tokenA, {
      title: 'Race journey',
      constraints: {
        kind: 'ubud_trip_preview',
        version: 1,
        answers: { destination: 'ubud', travelerCount: 1, nights: 1 },
        selections: {
          flightId: 'economy-example',
          hotelSlug: 'ubud-village-hotel',
          includedActivitySlugs: [],
        },
        itinerary: { days: [{ dayNumber: 1, stopSlugs: [] }] },
      },
    });
    assert.equal(raceDraft.status, 201, JSON.stringify(raceDraft.json));
    const raceId = String(raceDraft.json.id);
    const raceQuote = await httpJson(
      baseUrl,
      'POST',
      `/v1/trips/drafts/${raceId}/quote`,
      tokenA,
    );
    assert.equal(raceQuote.status, 201, JSON.stringify(raceQuote.json));
    const [raceBooking, raceDelete] = await Promise.all([
      httpJson(baseUrl, 'POST', '/v1/trips/demo-bookings', tokenA, {
        draftId: raceId,
        quoteId: raceQuote.json.id,
      }),
      httpJson(baseUrl, 'DELETE', `/v1/trips/drafts/${raceId}`, tokenA),
    ]);
    const outcomes = [raceBooking.status, raceDelete.status].sort().join(',');
    assert.ok(
      outcomes === '201,409' || outcomes === '204,404',
      `unexpected race outcomes booking=${raceBooking.status} delete=${raceDelete.status}`,
    );
    if (raceBooking.status === 201) {
      assert.equal(raceDelete.status, 409);
      assert.equal(
        (await httpJson(baseUrl, 'GET', `/v1/trips/drafts/${raceId}`, tokenA)).status,
        200,
      );
      assert.equal(
        (await httpJson(baseUrl, 'GET', `/v1/trips/demo-bookings/${raceBooking.json.id}`, tokenA))
          .status,
        200,
      );
    } else {
      assert.equal(raceDelete.status, 204);
      assert.equal(raceBooking.status, 404);
      assert.equal(
        (await httpJson(baseUrl, 'GET', `/v1/trips/drafts/${raceId}`, tokenA)).status,
        404,
      );
    }
    const staffToken = await auth.issueAccessToken({
      userId: randomUUID(),
      roles: ['administrator'],
    });
    const thailandStays = [
      { area: 'bangkok', areaName: 'Bangkok', price: 4000, firstNight: 1, lastNight: 3 },
      { area: 'phuket', areaName: 'Phuket', price: 6000, firstNight: 4, lastNight: 6 },
    ];
    const stops = [];
    const placeIds = [];
    for (const stay of thailandStays) {
      const destinationId = randomUUID();
      const placeId = randomUUID();
      const lodgingSlug = `${stay.area}-quote-test-hotel`;
      await fixtureDb.execute(sql`
        insert into catalog.destinations (id, slug, name_en, name_ar, country_code)
        values (${destinationId}::uuid, ${stay.area}, ${stay.areaName}, ${stay.areaName}, 'TH')
      `);
      await fixtureDb.execute(sql`
        insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, external_key)
        values (${placeId}::uuid, ${destinationId}::uuid, 'accommodation', ${lodgingSlug},
          ${stay.areaName}, ${stay.areaName}, ${lodgingSlug})
      `);
      for (const [table, id] of [
        [sql`catalog.destinations`, destinationId],
        [sql`catalog.places`, placeId],
      ] as const) {
        await fixtureDb.execute(sql`update ${table} set lifecycle_status = 'pending_verification' where id = ${id}::uuid`);
        await fixtureDb.execute(sql`update ${table} set lifecycle_status = 'verified', verified_at = now() where id = ${id}::uuid`);
        await fixtureDb.execute(sql`update ${table} set lifecycle_status = 'approved', approved_at = now() where id = ${id}::uuid`);
        await fixtureDb.execute(sql`update ${table} set lifecycle_status = 'published', published_at = now() where id = ${id}::uuid`);
      }
      const ratePath = `/v1/admin/catalog/places/${placeId}/demo-rate`;
      assert.equal((await httpJson(baseUrl, 'PUT', ratePath, tokenA, { amountEgp: stay.price })).status, 403);
      const saved = await httpJson(baseUrl, 'PUT', ratePath, staffToken, { amountEgp: stay.price });
      assert.equal(saved.status, 200, JSON.stringify(saved.json));
      assert.equal(saved.json.amountEgp, stay.price);
      placeIds.push(placeId);
      stops.push({
        id: stay.area, lodgingSlug, fromNight: stay.firstNight, toNight: stay.lastNight,
      });
    }

    const thaiConstraints = {
      kind: 'trip_preview',
      version: 1,
      answers: { destination: 'thailand', nights: 6, travelerCount: 2 },
      selections: {
        flightId: 'thailand-economy-demo',
        hotelSlug: stops[0]!.lodgingSlug,
        includedActivitySlugs: [],
        overnightStops: stops,
      },
      itinerary: {
        days: Array.from({ length: 6 }, (_, day) => ({ dayNumber: day + 1, stopSlugs: [] })),
      },
    };
    const estimatePath = '/v1/trips/drafts/pricing/estimate';
    const estimate = await httpJson(baseUrl, 'POST', estimatePath, tokenA, thaiConstraints);
    assert.equal(estimate.status, 200, JSON.stringify(estimate.json));
    assert.equal(estimate.json.totalEgp, 62000);

    const thaiDraft = await httpJson(baseUrl, 'POST', '/v1/trips/drafts', tokenA, {
      title: 'Thailand split trip',
      constraints: thaiConstraints,
    });
    assert.equal(thaiDraft.status, 201);
    const thaiQuotePath = `/v1/trips/drafts/${thaiDraft.json.id}/quote`;
    const thaiQuote = await httpJson(baseUrl, 'POST', thaiQuotePath, tokenA);
    assert.equal(thaiQuote.status, 201, JSON.stringify(thaiQuote.json));
    assert.equal(thaiQuote.json.totalEgp, estimate.json.totalEgp);

    const changed = await httpJson(baseUrl, 'PUT', `/v1/admin/catalog/places/${placeIds[1]}/demo-rate`,
      staffToken, { amountEgp: 7000 });
    assert.equal(changed.status, 200);
    const newEstimate = await httpJson(baseUrl, 'POST', estimatePath, tokenA, thaiConstraints);
    assert.equal(newEstimate.json.totalEgp, 65000);

    const payment = { draftId: thaiDraft.json.id, quoteId: thaiQuote.json.id };
    const thaiBooking = await httpJson(baseUrl, 'POST', '/v1/trips/demo-bookings', tokenA, payment);
    assert.equal(thaiBooking.status, 201, JSON.stringify(thaiBooking.json));
    assert.equal((thaiBooking.json.quote as Json).totalEgp, 62000);
    const thaiServices = thaiBooking.json.services as Json[];
    assert.equal(thaiServices.filter((service) => service.kind === 'stay').length, 2);
    assert.ok(thaiServices.every((service) => service.status === 'pending'));
    const replay = await httpJson(baseUrl, 'POST', '/v1/trips/demo-bookings', tokenA, payment);
    assert.equal(replay.json.id, thaiBooking.json.id);

  } catch (err) {
    primaryError = err;
  } finally {
    const cleanupErrors: Error[] = [];
    const runCleanup = async (label: string, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (err) {
        cleanupErrors.push(
          err instanceof Error ? err : new Error(`${label}: ${String(err)}`),
        );
      }
    };

    await runCleanup('fixtureSql.end', async () => {
      if (fixtureSql) await fixtureSql.end({ timeout: 5 });
    });
    await runCleanup('nestDrizzleClient.end', async () => {
      if (nestDrizzleClient?.end) await nestDrizzleClient.end({ timeout: 5 });
    });
    await runCleanup('app.close', async () => {
      if (app) await app.close();
    });
    await runCleanup('drop disposable database', async () => {
      await adminSql.unsafe(
        `select pg_terminate_backend(pid)
         from pg_stat_activity
         where datname = $1 and pid <> pg_backend_pid()`,
        [disposableDb],
      );
      await adminSql.unsafe(`drop database if exists "${disposableDb}"`);
    });
    await runCleanup('adminSql.end', async () => {
      await adminSql.end({ timeout: 5 });
    });

    if (primaryError && cleanupErrors.length > 0) {
      throw new AggregateError(
        [primaryError, ...cleanupErrors],
        `Test assertion failed and disposable database cleanup also failed (${cleanupErrors.length})`,
      );
    }
    if (primaryError) throw primaryError;
    if (cleanupErrors.length === 1) throw cleanupErrors[0];
    if (cleanupErrors.length > 1) {
      throw new AggregateError(
        cleanupErrors,
        `Disposable database cleanup failed (${cleanupErrors.length})`,
      );
    }
  }
});
