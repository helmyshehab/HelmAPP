/**
 * Traveler refund ledger on disposable Postgres databases, through real Nest HTTP guards with mock auth and the
 * in-memory mock payment provider: a fresh install, the migration over existing bookings, a full reapply, roles,
 * partial and full refunds, duplicate and concurrent requests, refunds that would exceed the amount paid, unknown and
 * declined provider answers, database guards, and delete restrictions. Synthetic fixtures only; no payment provider,
 * supplier, or SerpApi is called. Skips when DATABASE_URL is not set.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const migrationsDir = path.join(repoRoot, 'supabase/migrations');
const REFUND_MIGRATION = '20261222190000_payment_refunds.sql';

const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const OPERATOR_ID = '66666666-6666-6666-6666-666666666666';
const ADMIN_ID = '77777777-7777-7777-7777-777777777777';
const PAID = 600_000;

type Json = Record<string, any>;

async function httpJson(baseUrl: string, method: string, route: string, token: string | null, body?: unknown) {
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as Json };
}

const rejectsWith = (pattern: RegExp) => (err: unknown) => {
  const e = err as { message?: string; cause?: { message?: string } };
  assert.match(String(e.cause?.message ?? e.message ?? err), pattern);
  return true;
};

test('payment refunds: migrations, roles, partial and full refunds, duplicates, concurrency, unknown answers', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const files = listPlainPostgresMigrationFiles(repoRoot);
  assert.ok(files.includes(REFUND_MIGRATION), `missing ${REFUND_MIGRATION}`);
  const seed = readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8');
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const suffix = `${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const disposableDb = `helm_qa_refunds_${suffix}`;
  const freshDb = `helm_qa_refunds_fresh_${suffix}`;
  const urlFor = (name: string) => {
    const url = new URL(databaseUrl);
    url.pathname = `/${name}`;
    return url.toString();
  };
  let db: postgres.Sql | undefined;
  let second: postgres.Sql | undefined;
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let nestClient: { end: (opts?: object) => Promise<void> } | undefined;
  let primaryError: unknown;

  try {
    await t.test('a fresh install creates the refund ledger and its guards', async () => {
      await admin.unsafe(`create database "${freshDb}" template template0 encoding 'UTF8'`);
      const fresh = postgres(urlFor(freshDb), { max: 1, onnotice() {} });
      try {
        for (let pass = 0; pass < 2; pass++) {
          for (const f of files) await fresh.unsafe(readFileSync(path.join(migrationsDir, f), 'utf8'));
          await fresh.unsafe(seed);
        }
        const [row] = await fresh`
          select to_regclass('bookings.payment_refunds')::text as tbl,
            (select count(*)::int from pg_trigger where tgname in ('payment_refunds_enforce', 'payment_refunds_no_delete',
              'demo_trip_bookings_amount_refunded')) as triggers,
            (select count(*)::int from information_schema.columns where table_schema = 'bookings'
              and table_name = 'demo_trip_bookings' and column_name = 'amount_refunded_minor') as refunded_column,
            (select count(*)::int from bookings.payment_refunds) as rows`;
        assert.deepEqual({ ...row }, { tbl: 'bookings.payment_refunds', triggers: 3, refunded_column: 1, rows: 0 });
      } finally {
        await fresh.end({ timeout: 1 });
        await admin.unsafe(`drop database if exists "${freshDb}" with (force)`);
      }
    });

    await admin.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const disposableUrl = urlFor(disposableDb);
    db = postgres(disposableUrl, { max: 1, onnotice() {} });
    const client = db;
    const apply = async (list: string[]) => {
      for (const f of list) await client.unsafe(readFileSync(path.join(migrationsDir, f), 'utf8'));
    };
    await apply(files.filter((f) => f < REFUND_MIGRATION));
    await client.unsafe(seed);

    const makeBooking = async (opts: { paid?: number; mock?: boolean } = {}) => {
      const paid = opts.paid ?? PAID;
      const [booking] = await client<{ id: string }[]>`
        insert into bookings.demo_trip_bookings (user_id, draft_id, quote_id, title, quote_json, constraints_json,
          booking_kind, payment_status, currency, total_minor, deposit_minor, balance_minor, amount_paid_minor, mock_payment)
        values (${CUSTOMER_ID}::uuid, ${randomUUID()}::uuid, ${randomUUID()}::uuid, 'QA refund trip', '{}',
          ${client.json({ itinerary: { nights: 3, answers: { adults: 2 } } })}, 'thailand_combo',
          ${paid >= 2_000_000 ? 'paid_in_full' : 'deposit_paid'}, 'EGP', 2000000, 600000, 1400000, ${paid},
          ${opts.mock ?? true})
        returning id::text`;
      await client`insert into bookings.demo_booking_services (booking_id, kind, activity_slug, status, details)
        values (${booking!.id}::uuid, 'activity', 'qa-activity', 'pending', '{"label":"QA activity"}')`;
      return booking!.id;
    };
    await makeBooking();
    await makeBooking({ paid: 2_000_000 });

    const bookingsHash = async () => (await client`
      select md5(string_agg((to_jsonb(b) - 'amount_refunded_minor')::text, ',' order by id)) as h,
        (select md5(string_agg(to_jsonb(s)::text, ',' order by id)) from bookings.demo_booking_services s) as services
      from bookings.demo_trip_bookings b`)[0]!;

    await t.test('the migration upgrades existing bookings without changing them, and reapplies cleanly', async () => {
      const before = await bookingsHash();
      await apply([REFUND_MIGRATION]);
      assert.deepEqual(await bookingsHash(), before, 'the refund migration changes no existing booking or service');
      const [{ refunded }] = await client`select sum(amount_refunded_minor)::int as refunded from bookings.demo_trip_bookings`;
      assert.equal(refunded, 0);
      const ids = (await client<{ id: string }[]>`select id::text from bookings.demo_trip_bookings`).map(({ id }) => id);
      await apply(files);
      await client.unsafe(seed);
      const [after] = await client`
        select md5(string_agg((to_jsonb(b) - 'amount_refunded_minor')::text, ',' order by id)) as h
        from bookings.demo_trip_bookings b where id::text = any(${ids})`;
      assert.equal(after!.h, before.h, 'after reapplying every migration and the seed');
    });

    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', SUPABASE_JWT_SECRET: jwtSecret,
      SUPABASE_JWT_AUDIENCE: process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated', DATABASE_URL: disposableUrl,
      LOG_LEVEL: 'error', API_VERSION: 'v1', AI_PROVIDER: 'mock', PAYMENT_PROVIDER: 'mock', FLIGHT_PROVIDER: 'mock',
      NOTIFY_PROVIDER: 'console',
    });
    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { MockPaymentAdapter } = await import('../src/infrastructure/adapters/mock/mock-payment.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { PaymentRefundsService } = await import('../src/modules/bookings/payment-refunds.service.ts');
    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: { end: (opts?: object) => Promise<void> } }).$client;
    assert.notEqual(process.env.PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED, 'true');
    const service = nestApp.get(PaymentRefundsService);
    const payments = nestApp.get(MockPaymentAdapter);

    const root = (await nestApp.getUrl()) + '/v1/admin';
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });
    const administrator = await auth.issueAccessToken({ userId: ADMIN_ID, email: 'demo.admin@helm.local' });
    const refund = (bookingId: string, amountMinor: number, key = `qa-${randomUUID()}`, token: string | null = administrator,
      reason = 'Traveler cancelled; goodwill refund') =>
      httpJson(root, 'POST', '/refunds', token, { bookingId, amountMinor, reason, clientRequestKey: key });
    const retry = (id: string, token: string | null = administrator) => httpJson(root, 'POST', `/refunds/${id}/retry`, token, {});
    const ledger = (bookingId: string, token: string | null = operator) =>
      httpJson(root, 'GET', `/refunds?bookingId=${bookingId}`, token);
    const money = async (bookingId: string) => ({
      ...(await client`select amount_paid_minor::int as paid, amount_refunded_minor::int as refunded, payment_status as status
        from bookings.demo_trip_bookings where id = ${bookingId}::uuid`)[0]!,
    });
    const history = async (id: string) => [...(await client<{ action: string }[]>`
      select action from ops.audit_events where entity_type = 'payment_refund' and entity_id = ${id}::uuid
      order by created_at, id`)].map(({ action }) => action.replace('bookings.refund.', ''));
    const callsFor = (refundId: string) => payments.refundCalls.filter((c) => c.idempotencyKey === `helm-rf-${refundId}`).length;
    const rowCount = async (bookingId: string) =>
      (await client`select count(*)::int as n from bookings.payment_refunds where booking_id = ${bookingId}::uuid`)[0]!.n;

    await t.test('only administrators refund; operators read the ledger; travelers and ungranted roles are refused', async () => {
      const bookingId = await makeBooking();
      assert.equal((await refund(bookingId, 1000, undefined, null)).status, 401);
      assert.equal((await refund(bookingId, 1000, undefined, customer)).status, 403);
      assert.equal((await refund(bookingId, 1000, undefined, operator)).status, 403);
      assert.equal((await retry(randomUUID(), operator)).status, 403);
      assert.equal((await ledger(bookingId, customer)).status, 403);
      assert.equal((await ledger(bookingId, operator)).status, 200);
      const ungranted = { userId: randomUUID(), email: 'ungranted@helm.local', roles: ['administrator'],
        rolesSource: 'database', tokenUse: 'access' } as never;
      await assert.rejects(service.request(ungranted, { bookingId, amountMinor: 1000, reason: 'x', clientRequestKey: 'qa-ungranted' }),
        (err: any) => err.getStatus?.() === 403);
      for (const bad of [0, -5, 10.5]) assert.equal((await refund(bookingId, bad)).status, 400);
      assert.equal((await httpJson(root, 'POST', '/refunds', administrator,
        { bookingId, amountMinor: 1000, reason: 'x', clientRequestKey: 'short' })).status, 400);
      assert.equal(await rowCount(bookingId), 0);
      assert.equal(payments.refundCalls.length, 0);
    });

    await t.test('partial refunds add up to a full refund and nothing more', async () => {
      const bookingId = await makeBooking();
      const partial = await refund(bookingId, 200_000);
      assert.equal(partial.status, 200, JSON.stringify(partial.json));
      assert.deepEqual([partial.json.created, partial.json.refund.status, partial.json.refund.amountMinor],
        [true, 'succeeded', 200_000]);
      assert.match(partial.json.refund.providerRefundRef, /^MOCK-RF-/);
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: 200_000, status: 'deposit_paid' });
      const rest = await refund(bookingId, 400_000);
      assert.equal(rest.json.refund.status, 'succeeded');
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: PAID, status: 'deposit_paid' },
        'payment status is unchanged; the refunded total is recorded separately');
      const extra = await refund(bookingId, 1);
      assert.equal(extra.status, 409);
      assert.match(extra.json.detail, /Nothing paid on this booking is left to refund/);
      const listed = await ledger(bookingId);
      assert.deepEqual([listed.json.amountPaidMinor, listed.json.amountRefundedMinor, listed.json.pendingRefundMinor],
        [PAID, PAID, 0]);
      assert.deepEqual(listed.json.refunds.map((r: Json) => [r.amountMinor, r.status]), [[200_000, 'succeeded'], [400_000, 'succeeded']]);
      assert.deepEqual(await history(partial.json.refund.id), ['request', 'succeed']);
      const [event] = await client`select actor_user_id::text as actor, after_json ->> 'reason' as reason from ops.audit_events
        where entity_id = ${partial.json.refund.id}::uuid and action = 'bookings.refund.request'`;
      assert.deepEqual({ ...event }, { actor: ADMIN_ID, reason: 'Traveler cancelled; goodwill refund' });

      const whole = await makeBooking({ paid: 2_000_000 });
      const full = await refund(whole, 2_000_000);
      assert.equal(full.json.refund.status, 'succeeded');
      assert.deepEqual(await money(whole), { paid: 2_000_000, refunded: 2_000_000, status: 'paid_in_full' });
      const over = await refund(await makeBooking(), PAID + 1);
      assert.equal(over.status, 409);
      assert.match(over.json.detail, /more than the 600000 EGP minor units still refundable/);
    });

    await t.test('a repeated request key returns the same refund and never refunds twice', async () => {
      const bookingId = await makeBooking();
      const first = await refund(bookingId, 100_000, 'qa-dup-key-1');
      const again = await refund(bookingId, 100_000, 'qa-dup-key-1');
      assert.deepEqual([again.status, again.json.created, again.json.refund.id, again.json.refund.providerRefundRef],
        [200, false, first.json.refund.id, first.json.refund.providerRefundRef]);
      assert.equal(callsFor(first.json.refund.id), 1, 'a settled refund is not sent again');
      const changed = await refund(bookingId, 100_001, 'qa-dup-key-1');
      assert.equal(changed.status, 409);
      assert.match(changed.json.detail, /already used for a different refund/);
      const concurrent = await Promise.all([0, 1, 2, 3].map(() => refund(bookingId, 50_000, 'qa-dup-key-2')));
      assert.deepEqual(concurrent.map(({ status }) => status), [200, 200, 200, 200]);
      assert.equal(new Set(concurrent.map(({ json }) => json.refund.id)).size, 1);
      assert.deepEqual(concurrent.map(({ json }) => json.refund.status), ['succeeded', 'succeeded', 'succeeded', 'succeeded']);
      assert.equal(concurrent.filter(({ json }) => json.created).length, 1);
      assert.equal(new Set(concurrent.map(({ json }) => json.refund.providerRefundRef)).size, 1);
      assert.equal(payments.refunds.has(`helm-rf-${concurrent[0]!.json.refund.id}`), true);
      assert.equal(await rowCount(bookingId), 2);
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: 150_000, status: 'deposit_paid' });
      assert.deepEqual(await history(concurrent[0]!.json.refund.id), ['request', 'succeed']);
    });

    await t.test('concurrent refunds cannot together exceed the amount paid', async () => {
      const bookingId = await makeBooking();
      const results = await Promise.all([0, 1, 2].map(() => refund(bookingId, 250_000)));
      assert.deepEqual(results.map(({ status }) => status).sort(), [200, 200, 409]);
      assert.equal(results.filter(({ json }) => json.refund?.status === 'succeeded').length, 2);
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: 500_000, status: 'deposit_paid' });
      assert.equal(await rowCount(bookingId), 2);

      // The database refuses the same race without the service's lock.
      const raw = await makeBooking();
      second = postgres(disposableUrl, { max: 1, onnotice() {} });
      const insert = (sqlc: postgres.TransactionSql, key: string) => sqlc`
        insert into bookings.payment_refunds (booking_id, amount_minor, currency, client_request_key, provider, mock,
          reason, requested_by)
        values (${raw}::uuid, 400000, 'EGP', ${key}, 'mock', true, 'qa race', ${ADMIN_ID}::uuid)`;
      const settled = await Promise.allSettled([
        client.begin(async (tx) => { await insert(tx, 'qa-raw-race-1'); await tx`select pg_sleep(0.3)`; }),
        second.begin(async (tx) => { await tx`select pg_sleep(0.05)`; await insert(tx, 'qa-raw-race-2'); }),
      ]);
      assert.deepEqual(settled.map(({ status }) => status), ['fulfilled', 'rejected']);
      rejectsWith(/refunds would exceed the amount paid/)((settled[1] as PromiseRejectedResult).reason);
      assert.equal(await rowCount(raw), 1);
    });

    await t.test('an unknown provider answer leaves the refund open, reserved, and retried with the same key', async () => {
      const bookingId = await makeBooking();
      payments.refundScript.push('lost_response');
      const lost = await refund(bookingId, 300_000, 'qa-lost-1');
      assert.equal(lost.status, 503);
      assert.match(lost.json.detail, /stays open and counts against the amount paid/);
      const [open] = (await ledger(bookingId)).json.refunds as Json[];
      assert.deepEqual([open!.status, open!.providerRefundRef], ['requested', null]);
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: 0, status: 'deposit_paid' });
      assert.equal((await ledger(bookingId)).json.pendingRefundMinor, 300_000);
      assert.deepEqual(await history(open!.id), ['request'], 'an unknown answer writes no outcome');
      const blocked = await refund(bookingId, 300_001);
      assert.equal(blocked.status, 409, 'the open refund still counts against the amount paid');

      const repeated = await refund(bookingId, 300_000, 'qa-lost-1');
      assert.deepEqual([repeated.status, repeated.json.created, repeated.json.refund.status], [200, false, 'succeeded']);
      assert.equal(callsFor(open!.id), 2, 'the retry reached the same provider refund');
      assert.equal(payments.refundCalls.filter((c) => c.bookingId === bookingId).length, 2);
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: 300_000, status: 'deposit_paid' });
      assert.deepEqual(await history(open!.id), ['request', 'succeed']);
      assert.deepEqual((await retry(open!.id)).json.status, 'succeeded');
      assert.equal(callsFor(open!.id), 2, 'a settled refund is not sent again');

      payments.refundScript.push('unreachable');
      const unreached = await refund(bookingId, 100_000);
      assert.equal(unreached.status, 503);
      const [, pending] = (await ledger(bookingId)).json.refunds as Json[];
      const retried = await retry(pending!.id);
      assert.deepEqual([retried.status, retried.json.status], [200, 'succeeded']);
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: 400_000, status: 'deposit_paid' });

      payments.refundScript.push('decline');
      const declined = await refund(bookingId, 200_000);
      assert.deepEqual([declined.json.refund.status, declined.json.refund.failureReason],
        ['failed', 'MOCK: provider declined the refund']);
      assert.deepEqual(await history(declined.json.refund.id), ['request', 'fail']);
      const afterDecline = await refund(bookingId, 200_000);
      assert.equal(afterDecline.json.refund.status, 'succeeded', 'a declined refund releases its amount');
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: PAID, status: 'deposit_paid' });
    });

    await t.test('refunds run only on mock-payment bookings', async () => {
      const bookingId = await makeBooking({ mock: false });
      const callsBefore = payments.refundCalls.length;
      const refused = await refund(bookingId, 1000);
      assert.equal(refused.status, 409);
      assert.match(refused.json.detail, /only on mock-payment bookings/);
      assert.equal(await rowCount(bookingId), 0);
      assert.equal(payments.refundCalls.length, callsBefore);
    });

    await t.test('refund records and the refunded total cannot be edited, skipped ahead, or deleted', async () => {
      const bookingId = await makeBooking();
      const done = (await refund(bookingId, 1000)).json.refund;
      await assert.rejects(client`update bookings.payment_refunds set amount_minor = 1 where id = ${done.id}::uuid`,
        rejectsWith(/refund requests are immutable/));
      await assert.rejects(client`update bookings.payment_refunds set status = 'failed', failed_at = now(),
        failure_reason = 'x' where id = ${done.id}::uuid`, rejectsWith(/cannot move from succeeded to failed/));
      await assert.rejects(client`delete from bookings.payment_refunds where id = ${done.id}::uuid`,
        rejectsWith(/kept as history/));
      await assert.rejects(client`update bookings.demo_trip_bookings set amount_refunded_minor = 0 where id = ${bookingId}::uuid`,
        rejectsWith(/changes only when a refund succeeds/));
      await assert.rejects(client`update bookings.demo_trip_bookings set amount_paid_minor = 500 where id = ${bookingId}::uuid`,
        rejectsWith(/demo_trip_bookings_amount_refunded_within_paid/));
      await assert.rejects(client`insert into bookings.payment_refunds (booking_id, amount_minor, currency, client_request_key,
          provider, mock, reason, requested_by, status, provider_refund_ref, succeeded_at)
        values (${bookingId}::uuid, 10, 'EGP', 'qa-direct-succeeded', 'mock', true, 'x', ${ADMIN_ID}::uuid, 'succeeded',
          'X', now())`, rejectsWith(/start as requested/));
      await assert.rejects(client`insert into bookings.payment_refunds (booking_id, amount_minor, currency, client_request_key,
          provider, mock, reason, requested_by)
        values (${bookingId}::uuid, 10, 'USD', 'qa-direct-usd', 'mock', true, 'x', ${ADMIN_ID}::uuid)`,
        rejectsWith(/booking currency EGP/));
    });

    await t.test('delete restrictions keep refund history and leave bookings without refunds deletable', async () => {
      const [{ n }] = await client`select count(*)::int as n from bookings.payment_refunds`;
      const [refunded] = await client<{ id: string }[]>`select booking_id::text as id from bookings.payment_refunds limit 1`;
      await assert.rejects(client`delete from bookings.demo_trip_bookings where id = ${refunded!.id}::uuid`,
        rejectsWith(/foreign key/));
      await assert.rejects(client`delete from identity.user_accounts where id = ${ADMIN_ID}::uuid`, rejectsWith(/foreign key/));
      await assert.rejects(client`delete from identity.user_accounts where id = ${CUSTOMER_ID}::uuid`, rejectsWith(/foreign key/));
      assert.equal((await client`select count(*)::int as n from bookings.payment_refunds`)[0]!.n, n);
      const unrelated = await makeBooking();
      await client`delete from bookings.demo_trip_bookings where id = ${unrelated}::uuid`;
      const [{ left }] = await client`select count(*)::int as left from bookings.demo_booking_services
        where booking_id = ${unrelated}::uuid`;
      assert.equal(left, 0, 'a booking without refunds still deletes with its services');
    });

    await t.test('reapplying every migration keeps refunds and refunded totals', async () => {
      const snapshot = async () => (await client`
        select (select md5(string_agg(to_jsonb(r)::text, ',' order by id)) from bookings.payment_refunds r) as refunds,
          (select md5(string_agg(to_jsonb(b)::text, ',' order by id)) from bookings.demo_trip_bookings b) as bookings`)[0]!;
      const before = await snapshot();
      await apply(files);
      await client.unsafe(seed);
      assert.deepEqual(await snapshot(), before);
    });
  } catch (err) {
    primaryError = err;
    throw err;
  } finally {
    try {
      await app?.close();
      await nestClient?.end({ timeout: 1 }).catch(() => undefined);
      await second?.end({ timeout: 1 });
      await db?.end({ timeout: 1 });
      await admin.unsafe(`drop database if exists "${disposableDb}" with (force)`);
      await admin.unsafe(`drop database if exists "${freshDb}" with (force)`);
    } catch (cleanupError) {
      if (!primaryError) throw cleanupError;
    } finally {
      await admin.end({ timeout: 1 });
    }
  }
});
