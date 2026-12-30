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

    // Each paid booking has its succeeded mock charges: a 600,000 deposit, plus a 1,400,000 balance when paid in full.
    const charges = new Map<string, { deposit: string; balance: string | null }>();
    const charge = async (bookingId: string, purpose: string, amount: number, status = 'succeeded', currency = 'EGP',
      mock = true) => (await client<{ id: string }[]>`
        insert into bookings.payment_intents (booking_id, user_id, purpose, amount_minor, currency, client_request_key,
          provider, provider_session_id, status, mock)
        values (${bookingId}::uuid, ${CUSTOMER_ID}::uuid, ${purpose}, ${amount}, ${currency}, ${`qa-pay-${randomUUID()}`},
          'mock', ${`mock_${randomUUID().replace(/-/g, '')}`}, ${status}, ${mock})
        returning id::text`)[0]!.id;
    const makeBooking = async (opts: { paid?: number; mock?: boolean; servicesConfirmed?: boolean; estimateId?: string; schedule?: Json[] } = {}) => {
      const paid = opts.paid ?? PAID;
      const [booking] = await client<{ id: string }[]>`
        insert into bookings.demo_trip_bookings (user_id, draft_id, quote_id, title, quote_json, constraints_json,
          booking_kind, payment_status, currency, total_minor, deposit_minor, balance_minor, amount_paid_minor, mock_payment, estimate_snapshot_id)
        values (${CUSTOMER_ID}::uuid, ${randomUUID()}::uuid, ${randomUUID()}::uuid, 'QA refund trip', '{}',
          ${client.json({ itinerary: { nights: 3, answers: { adults: 2 }, schedule: opts.schedule ?? [] } })}, 'thailand_combo',
          ${paid >= 2_000_000 ? 'paid_in_full' : 'deposit_paid'}, 'EGP', 2000000, 600000, 1400000, ${paid},
          ${opts.mock ?? true}, ${opts.estimateId ?? null}::uuid)
        returning id::text`;
      await client`insert into bookings.demo_booking_services (booking_id, kind, activity_slug, status, details)
        values (${booking!.id}::uuid, 'activity', 'qa-activity', ${opts.servicesConfirmed ? 'confirmed' : 'pending'},
          '{"label":"QA activity"}')`;
      const deposit = await charge(booking!.id, 'deposit', 600_000, 'succeeded', 'EGP', opts.mock ?? true);
      const balance = paid >= 2_000_000 ? await charge(booking!.id, 'balance', 1_400_000) : null;
      charges.set(booking!.id, { deposit, balance });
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
      NOTIFY_PROVIDER: 'console', PHUKET_BOOKING_CHECKOUT_ENABLED: 'true', PLANNER_DETERMINISTIC_ENABLED: 'true',
      PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED: 'false', STORAGE_PROVIDER: 'mock',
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
      reason = 'Traveler cancelled; goodwill refund', paymentIntentId = charges.get(bookingId)?.deposit ?? randomUUID()) =>
      httpJson(root, 'POST', '/refunds', token, { bookingId, paymentIntentId, amountMinor, reason, clientRequestKey: key });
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

    const stayDetails = {
      property: 'Fixture Bangkok Hotel', room: 'Assigned by the hotel', reservationReference: 'FIXTURE-BKK-001',
      checkInAt: '2027-03-16T15:00:00+07:00', checkOutAt: '2027-03-19T11:00:00+07:00',
    };
    const confirmStay = async (bookingId: string, area = 'sukhumvit') => {
      const [row] = await client<{ id: string }[]>`
        insert into bookings.demo_booking_services (booking_id, kind, lodging_slug, status)
        values (${bookingId}::uuid, 'stay', ${area}, 'pending') returning id::text
      `;
      const route = `/trips/demo-bookings/${bookingId}/services/${row!.id}`;
      assert.equal((await httpJson(root, 'PATCH', route, operator, { status: 'confirmed', details: stayDetails })).status, 200);
      return { id: row!.id, route };
    };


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
      await assert.rejects(service.request(ungranted, {
        bookingId, paymentIntentId: charges.get(bookingId)!.deposit, amountMinor: 1000, reason: 'x',
        clientRequestKey: 'qa-ungranted',
      }), (err: any) => err.getStatus?.() === 403);
      for (const bad of [0, -5, 10.5]) assert.equal((await refund(bookingId, bad)).status, 400);
      assert.equal((await httpJson(root, 'POST', '/refunds', administrator, {
        bookingId, paymentIntentId: charges.get(bookingId)!.deposit, amountMinor: 1000, reason: 'x', clientRequestKey: 'short',
      })).status, 400);
      assert.equal((await httpJson(root, 'POST', '/refunds', administrator,
        { bookingId, amountMinor: 1000, reason: 'x', clientRequestKey: 'qa-no-charge' })).status, 400, 'a charge is required');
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
      assert.match(extra.json.detail, /Nothing paid by this charge is left to refund/);
      const listed = await ledger(bookingId);
      assert.deepEqual([listed.json.amountPaidMinor, listed.json.amountRefundedMinor, listed.json.pendingRefundMinor],
        [PAID, PAID, 0]);
      assert.deepEqual(listed.json.refunds.map((r: Json) => [r.amountMinor, r.status]), [[200_000, 'succeeded'], [400_000, 'succeeded']]);
      assert.deepEqual(await history(partial.json.refund.id), ['request', 'succeed']);
      const [event] = await client`select actor_user_id::text as actor, after_json ->> 'reason' as reason from ops.audit_events
        where entity_id = ${partial.json.refund.id}::uuid and action = 'bookings.refund.request'`;
      assert.deepEqual({ ...event }, { actor: ADMIN_ID, reason: 'Traveler cancelled; goodwill refund' });

      // A booking paid in full refunds each charge up to that charge, never one charge for another's amount.
      const whole = await makeBooking({ paid: 2_000_000 });
      const { deposit, balance } = charges.get(whole)!;
      const tooMuch = await refund(whole, 600_001, undefined, administrator, undefined, deposit);
      assert.equal(tooMuch.status, 409);
      assert.match(tooMuch.json.detail, /more than the 600000 EGP minor units still refundable from this charge/);
      for (const [amount, intent] of [[600_000, deposit], [1_400_000, balance!]] as const) {
        assert.equal((await refund(whole, amount, undefined, administrator, undefined, intent)).json.refund.status, 'succeeded');
      }
      assert.deepEqual(await money(whole), { paid: 2_000_000, refunded: 2_000_000, status: 'paid_in_full' });
      const wholeLedger = (await ledger(whole)).json;
      assert.deepEqual(wholeLedger.charges.map((c: Json) => [c.purpose, c.amountMinor, c.refundedMinor, c.pendingRefundMinor]),
        [['deposit', 600_000, 600_000, 0], ['balance', 1_400_000, 1_400_000, 0]]);
      assert.deepEqual(wholeLedger.refunds.map((r: Json) => r.paymentIntentId), [deposit, balance]);
    });

    await t.test('a refund must return a succeeded mock charge of the same booking in its currency', async () => {
      const bookingId = await makeBooking();
      const other = await makeBooking();
      const failedCharge = await charge(bookingId, 'balance', 100_000, 'failed');
      const createdCharge = await charge(bookingId, 'balance', 100_000, 'created');
      for (const intent of [failedCharge, createdCharge, charges.get(other)!.deposit, randomUUID()]) {
        const refused = await refund(bookingId, 1000, undefined, administrator, undefined, intent);
        assert.equal(refused.status, 409);
        assert.match(refused.json.detail, /succeeded mock charge of this booking/);
      }
      assert.equal(await rowCount(bookingId), 0);
      const sqlInsert = (intent: string, currency = 'EGP') => client`
        insert into bookings.payment_refunds (booking_id, payment_intent_id, amount_minor, currency, client_request_key,
          provider, mock, reason, requested_by)
        values (${bookingId}::uuid, ${intent}::uuid, 10, ${currency}, ${`qa-direct-${randomUUID()}`}, 'mock', true, 'x',
          ${ADMIN_ID}::uuid)`;
      await assert.rejects(sqlInsert(failedCharge), rejectsWith(/succeeded charge of the same booking/));
      await assert.rejects(sqlInsert(charges.get(other)!.deposit), rejectsWith(/succeeded charge of the same booking/));
      const usdCharge = await charge(bookingId, 'balance', 100_000, 'succeeded', 'USD');
      await assert.rejects(sqlInsert(usdCharge), rejectsWith(/charge currency USD/));
      await assert.rejects(sqlInsert(usdCharge, 'USD'), rejectsWith(/booking currency EGP/));
      const paidInFull = await makeBooking({ paid: 2_000_000 });
      await assert.rejects(client`
        insert into bookings.payment_refunds (booking_id, payment_intent_id, amount_minor, currency, client_request_key,
          provider, mock, reason, requested_by)
        values (${paidInFull}::uuid, ${charges.get(paidInFull)!.deposit}::uuid, 600001, 'EGP', 'qa-direct-over-charge',
          'mock', true, 'x', ${ADMIN_ID}::uuid)`, rejectsWith(/refunds would exceed the charge \(600000 charged/));
      assert.equal(await rowCount(bookingId), 0);
      const done = (await refund(bookingId, 1000)).json.refund;
      await assert.rejects(client`update bookings.payment_intents set status = 'failed'
        where id = ${done.paymentIntentId}::uuid`, rejectsWith(/charge with refunds keeps its booking, status, amount/));
      await assert.rejects(client`update bookings.payment_intents set amount_minor = 1
        where id = ${done.paymentIntentId}::uuid`, rejectsWith(/charge with refunds keeps/));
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

      // The same race on one charge of a booking paid in full stops at the charge, not the booking's paid total.
      const whole = await makeBooking({ paid: 2_000_000 });
      const onDeposit = await Promise.all([0, 1, 2].map(() => refund(whole, 250_000)));
      assert.deepEqual(onDeposit.map(({ status }) => status).sort(), [200, 200, 409]);
      assert.deepEqual(await money(whole), { paid: 2_000_000, refunded: 500_000, status: 'paid_in_full' });

      // The database refuses the same race without the service's lock.
      const raw = await makeBooking();
      second = postgres(disposableUrl, { max: 1, onnotice() {} });
      const insert = (sqlc: postgres.TransactionSql, key: string) => sqlc`
        insert into bookings.payment_refunds (booking_id, payment_intent_id, amount_minor, currency, client_request_key,
          provider, mock, reason, requested_by)
        values (${raw}::uuid, ${charges.get(raw)!.deposit}::uuid, 400000, 'EGP', ${key}, 'mock', true, 'qa race',
          ${ADMIN_ID}::uuid)`;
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

    await t.test('duplicate provider answers settle a refund once', async () => {
      const bookingId = await makeBooking();
      payments.refundScript.push('lost_response');
      assert.equal((await refund(bookingId, 250_000, 'qa-dup-answer')).status, 503);
      const [open] = (await ledger(bookingId)).json.refunds as Json[];
      const retries = await Promise.all([0, 1, 2, 3].map(() => retry(open!.id)));
      assert.deepEqual(retries.map(({ status, json }) => [status, json.status]),
        [[200, 'succeeded'], [200, 'succeeded'], [200, 'succeeded'], [200, 'succeeded']]);
      assert.equal(new Set(retries.map(({ json }) => json.providerRefundRef)).size, 1);
      assert.equal(callsFor(open!.id), 5, 'every retry used the same provider key');
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: 250_000, status: 'deposit_paid' });
      assert.deepEqual(await history(open!.id), ['request', 'succeed']);
      await assert.rejects(client`update bookings.payment_refunds set provider_refund_ref = 'MOCK-RF-again'
        where id = ${open!.id}::uuid`, rejectsWith(/cannot move from succeeded to succeeded/));
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: 250_000, status: 'deposit_paid' });
    });

    await t.test('a failed write leaves the ledger, refunded total, audit history, and roles consistent', async () => {
      const bookingId = await makeBooking();
      const totals = async () => ({
        ...(await money(bookingId)),
        rows: (await client`select status, count(*)::int as n from bookings.payment_refunds where booking_id = ${bookingId}::uuid
          group by status order by status`).map((r) => `${r.status}:${r.n}`).join(','),
        audits: (await client`select count(*)::int as n from ops.audit_events e join bookings.payment_refunds r on r.id = e.entity_id
          where r.booking_id = ${bookingId}::uuid`)[0]!.n,
      });
      // The audit write for a succeeded refund fails: the outcome rolls back and the refund stays open and reserved.
      await client.unsafe(`
        create or replace function public.qa_fail_refund_audit() returns trigger language plpgsql as $$
        begin
          if new.action = 'bookings.refund.succeed' then raise exception 'QA: audit store unavailable'; end if;
          return new;
        end $$;
        create trigger qa_fail_refund_audit before insert on ops.audit_events
          for each row execute function public.qa_fail_refund_audit();`);
      try {
        const broken = await refund(bookingId, 200_000, 'qa-audit-fail');
        assert.equal(broken.status, 500);
        assert.deepEqual(await totals(), { paid: PAID, refunded: 0, status: 'deposit_paid', rows: 'requested:1', audits: 1 });
        assert.equal((await refund(bookingId, 400_001)).status, 409, 'the open refund still reserves its amount');
      } finally {
        await client.unsafe(`drop trigger qa_fail_refund_audit on ops.audit_events;
          drop function public.qa_fail_refund_audit();`);
      }
      const [open] = (await ledger(bookingId)).json.refunds as Json[];
      const healed = await retry(open!.id);
      assert.deepEqual([healed.status, healed.json.status], [200, 'succeeded']);
      assert.equal(callsFor(open!.id), 2);
      assert.deepEqual(await totals(), { paid: PAID, refunded: 200_000, status: 'deposit_paid', rows: 'succeeded:1', audits: 2 });

      // The administrator loses the role after the provider call: nothing is recorded until a current administrator retries.
      const [grant] = await client`select id::text from identity.user_roles where user_id = ${ADMIN_ID}::uuid
        and role::text = 'administrator' and revoked_at is null`;
      payments.refundScript.push('lost_response');
      assert.equal((await refund(bookingId, 100_000, 'qa-role-lost')).status, 503);
      await client`update identity.user_roles set revoked_at = now() where id = ${grant!.id}::uuid`;
      try {
        const [pending] = ((await ledger(bookingId)).json.refunds as Json[]).filter((r) => r.status === 'requested');
        const refused = await retry(pending!.id);
        assert.equal(refused.status, 403);
        assert.deepEqual(await totals(), { paid: PAID, refunded: 200_000, status: 'deposit_paid', rows: 'requested:1,succeeded:1', audits: 3 });
        assert.equal((await refund(bookingId, 1000)).status, 403);
      } finally {
        await client`update identity.user_roles set revoked_at = null where id = ${grant!.id}::uuid`;
      }
      const [pending] = ((await ledger(bookingId)).json.refunds as Json[]).filter((r) => r.status === 'requested');
      assert.equal((await retry(pending!.id)).json.status, 'succeeded');
      assert.deepEqual(await totals(), { paid: PAID, refunded: 300_000, status: 'deposit_paid', rows: 'succeeded:2', audits: 4 });

      // A refused insert writes no refund and no audit row, and calls no provider.
      const callsBefore = payments.refundCalls.length;
      assert.equal((await refund(bookingId, 300_001)).status, 409);
      assert.equal(payments.refundCalls.length, callsBefore);
      assert.deepEqual(await totals(), { paid: PAID, refunded: 300_000, status: 'deposit_paid', rows: 'succeeded:2', audits: 4 });
    });

    await t.test('after a deposit refund the traveler cannot pay the earlier balance', async () => {
      const checkout = (await nestApp.getUrl()) + '/v1/planner/checkout';
      const trips = (await nestApp.getUrl()) + '/v1/trips/demo-bookings';
      const view = async (bookingId: string) => (await httpJson(checkout, 'GET', `/bookings/${bookingId}`, customer)).json;
      const tripView = async (bookingId: string) => {
        const res = await httpJson(trips, 'GET', `/${bookingId}`, customer);
        assert.equal(res.status, 200, JSON.stringify(res.json));
        return [res.json.canPayBalance, res.json.amountRefundedMinor, res.json.refundPendingMinor, res.json.paymentStatus];
      };
      const payBalance = (bookingId: string, key = `qa-bal-${randomUUID()}`) =>
        httpJson(checkout, 'POST', `/bookings/${bookingId}/pay-balance`, customer, { clientRequestKey: key });
      const balanceCharges = async (bookingId: string) => (await client`select count(*)::int as n from bookings.payment_intents
        where booking_id = ${bookingId}::uuid and purpose = 'balance'`)[0]!.n;

      // Control: a confirmed booking with no refund can pay its balance.
      const control = await makeBooking({ servicesConfirmed: true });
      const before = await view(control);
      assert.deepEqual([before.canPayBalance, before.remainingMinor, before.amountRefundedMinor, before.refundPendingMinor],
        [true, 1_400_000, 0, 0], JSON.stringify(before));
      assert.deepEqual(await tripView(control), [true, 0, 0, 'deposit_paid']);
      const paidOff = await payBalance(control);
      assert.deepEqual([paidOff.status, paidOff.json.paymentStatus], [200, 'paid_in_full'], JSON.stringify(paidOff.json));

      for (const amount of [100_000, PAID]) {
        const bookingId = await makeBooking({ servicesConfirmed: true });
        assert.equal((await refund(bookingId, amount)).json.refund.status, 'succeeded');
        const after = await view(bookingId);
        assert.deepEqual([after.canPayBalance, after.amountRefundedMinor, after.paymentStatus], [false, amount, 'deposit_paid']);
        assert.deepEqual(await tripView(bookingId), [false, amount, 0, 'deposit_paid']);
        const refused = await payBalance(bookingId);
        assert.equal(refused.status, 409);
        assert.match(refused.json.detail, /has a refund, so its earlier balance is no longer due/);
        assert.equal(await balanceCharges(bookingId), 0);
        assert.deepEqual(await money(bookingId), { paid: PAID, refunded: amount, status: 'deposit_paid' });
      }

      // An open refund with an unknown answer also closes the balance.
      const open = await makeBooking({ servicesConfirmed: true });
      payments.refundScript.push('lost_response');
      assert.equal((await refund(open, 50_000)).status, 503);
      const pendingView = await view(open);
      assert.deepEqual([pendingView.canPayBalance, pendingView.refundPendingMinor], [false, 50_000]);
      assert.deepEqual(await tripView(open), [false, 0, 50_000, 'deposit_paid']);
      assert.equal((await payBalance(open)).status, 409);
      assert.equal(await balanceCharges(open), 0);

      // A balance paid before the refund is still returned by its original key.
      const settled = await makeBooking({ servicesConfirmed: true });
      const key = `qa-bal-${randomUUID()}`;
      assert.equal((await payBalance(settled, key)).json.paymentStatus, 'paid_in_full');
      assert.equal((await refund(settled, 100_000)).json.refund.status, 'succeeded');
      const replay = await payBalance(settled, key);
      assert.deepEqual([replay.status, replay.json.paymentAttempt.reused, replay.json.amountPaidMinor], [200, true, 2_000_000]);
      assert.equal(await balanceCharges(settled), 1);
    });

    await t.test('a manual Thailand cancellation retires the voucher and a lost refund response settles once', async () => {
      const bookingId = await makeBooking({ servicesConfirmed: true });
      const stay = await confirmStay(bookingId);
      const bookingRoute = `/trips/demo-bookings/${bookingId}`;
      const baseUrl = (await nestApp.getUrl()) + '/v1';
      const bookingView = () => httpJson(baseUrl, 'GET', bookingRoute, customer);
      const documentRoute = stay.route + '/document';
      const document = () => httpJson(baseUrl, 'GET', documentRoute, customer);
      const uploadVoucher = async () => {
        const form = new FormData();
        form.append('file', new Blob(['%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n' +
          'trailer << /Root 1 0 R >>\n%%EOF\n'], { type: 'application/pdf' }), 'fixture-stay.pdf');
        return fetch(root + documentRoute, { method: 'POST', headers: { Authorization: 'Bearer ' + operator }, body: form });
      };
      const uploaded = await uploadVoucher();
      assert.equal(uploaded.status, 201, await uploaded.text());
      assert.equal((await document()).status, 200);
      assert.equal((await bookingView()).json.canPayBalance, true);

      const reason = 'Staff confirmed the hotel cancellation offline';
      const cancellationReference = 'FIXTURE-CANCELLATION-1';
      const cancel = (token: string | null = administrator, body = { reason, cancellationReference }) =>
        httpJson(root, 'POST', stay.route + '/cancel', token, body);
      assert.equal((await cancel(null)).status, 401);
      assert.equal((await cancel(customer)).status, 403);
      assert.equal((await cancel(operator)).status, 403);
      assert.equal((await cancel(administrator, { reason: ' ', cancellationReference })).status, 400);

      const providerRefundCount = payments.refunds.size;
      const results = await Promise.all([cancel(), cancel(), cancel()]);
      assert.ok(results.every(({ status }) => status === 200), JSON.stringify(results));
      assert.equal(results.filter(({ json }) => !json.reused).length, 1);
      const cancellationId = results[0]!.json.cancellation.id;
      assert.ok(results.every(({ json }) => json.cancellation.id === cancellationId));
      assert.equal(results[0]!.json.cancellation.cancelledBy, ADMIN_ID);
      assert.equal((await cancel(administrator, { reason: 'Different reason', cancellationReference })).status, 409);
      assert.equal(await rowCount(bookingId), 0);
      assert.equal(payments.refunds.size, providerRefundCount);
      assert.equal((await document()).status, 404);
      assert.equal((await httpJson(root, 'GET', documentRoute, operator)).status, 404);
      const after = (await bookingView()).json;
      assert.equal(after.canPayBalance, false);
      assert.equal(after.totalMinor, 2_000_000);
      assert.ok(after.services.some(({ kind, status }: Json) => kind === 'activity' && status === 'confirmed'));
      const cancelled = after.services.find(({ id }: Json) => id === stay.id);
      assert.deepEqual([cancelled.status, cancelled.cancelled, cancelled.document.available], ['needs_attention', true, false]);
      assert.match(cancelled.attentionNote, /cancelled with the hotel/);
      for (const privateField of [reason, cancellationReference, stayDetails.reservationReference, 'fixture-stay.pdf']) {
        assert.ok(!JSON.stringify(after).includes(privateField));
      }
      assert.equal((await httpJson(root, 'PATCH', stay.route, operator, { status: 'confirmed', details: stayDetails })).status, 409);
      assert.equal((await uploadVoucher()).status, 409);
      await assert.rejects(client`update bookings.demo_booking_services set status = 'confirmed'
        where id = ${stay.id}::uuid`, rejectsWith(/manually cancelled Thailand stay cannot be reopened/));
      const [cancellationLog] = await client`
        select previous_service->>'document_file_name' as voucher,
          previous_service->'details'->>'reservationReference' as reference
        from bookings.thailand_stay_cancellations where id = ${cancellationId}::uuid
      `;
      assert.deepEqual(cancellationLog, { voucher: 'fixture-stay.pdf', reference: stayDetails.reservationReference });
      const [audit] = await client`
        select count(*)::int as count from ops.audit_events where action = 'bookings.thailand_stay.cancelled'
          and entity_id = ${cancellationId}::uuid
      `;
      assert.equal(audit?.count, 1);
      const balancePath = `/planner/checkout/bookings/${bookingId}/pay-balance`;
      assert.equal((await httpJson(baseUrl, 'POST', balancePath, customer, { clientRequestKey: randomUUID() })).status, 409);

      payments.refundScript.push('lost_response');
      const refundKey = randomUUID();
      assert.equal((await refund(bookingId, 100_000, refundKey)).status, 503);
      const open = (await ledger(bookingId)).json.refunds[0];
      assert.equal(open.status, 'requested');
      const settlement = await retry(open.id);
      assert.equal(settlement.status, 200);
      assert.equal(settlement.json.status, 'succeeded');
      assert.equal((await retry(open.id)).json.id, open.id);
      assert.equal((await refund(bookingId, 100_000, refundKey)).json.refund.id, open.id);
      assert.equal(await rowCount(bookingId), 1);
      assert.equal(payments.refunds.size, providerRefundCount + 1);
      assert.equal(payments.refunds.get(`helm-rf-${open.id}`)?.amountMinor, 100_000);
      assert.deepEqual(await money(bookingId), { paid: PAID, refunded: 100_000, status: 'deposit_paid' });
      assert.equal((await bookingView()).json.amountRefundedMinor, 100_000);
      assert.equal((await document()).status, 404);

      const exactPlace = randomUUID();
      const property = randomUUID();
      const [exactEstimate] = await client<{ id: string }[]>`
        insert into pricing.estimate_snapshots (calculation_version, commercial_settings_id, display_currency,
          normalized_inputs, selected_inventory, rate_versions, line_items, totals, completeness, is_complete, hard_budget_eligible)
        select 'qa-mixed-package', id, 'EGP', '{}',
          ${client.json({ comboQuoteEvidence: { hotels: [{ basis: 'exact_unit', placeId: exactPlace }, { basis: 'property', placeId: property }] } })},
          '{}', '[]', '{}', '{}', true, false from pricing.commercial_settings order by version_no limit 1
        returning id::text
      `;
      const mixed = await makeBooking({ estimateId: exactEstimate!.id, schedule: [
        { role: 'accommodation', areaSlug: 'sukhumvit', placeId: exactPlace },
        { role: 'accommodation', areaSlug: 'patong', placeId: property },
      ] });
      const exactStay = await confirmStay(mixed);
      const propertyStay = await confirmStay(mixed, 'patong');
      const rejected = await httpJson(root, 'POST', exactStay.route + '/cancel', administrator, { reason });
      assert.equal(rejected.status, 409);
      assert.match(rejected.json.detail, /exact-unit supplier cancellation/);
      assert.equal((await httpJson(root, 'POST', propertyStay.route + '/cancel', administrator, { reason })).status, 200);
      assert.equal(await rowCount(mixed), 0);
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
      await assert.rejects(client`insert into bookings.payment_refunds (booking_id, payment_intent_id, amount_minor,
          currency, client_request_key, provider, mock, reason, requested_by, status, provider_refund_ref, succeeded_at)
        values (${bookingId}::uuid, ${done.paymentIntentId}::uuid, 10, 'EGP', 'qa-direct-succeeded', 'mock', true, 'x',
          ${ADMIN_ID}::uuid, 'succeeded', 'X', now())`, rejectsWith(/start as requested/));
      await assert.rejects(client`update bookings.payment_refunds set payment_intent_id = ${randomUUID()}::uuid
        where id = ${done.id}::uuid`, rejectsWith(/refund requests are immutable/));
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
