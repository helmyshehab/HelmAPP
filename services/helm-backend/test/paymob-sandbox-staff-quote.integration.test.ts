/**
 * Paymob sandbox staff-quote checkout against a local Paymob fixture.
 * Disposable Postgres only. Does not call accept.paymob.com.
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
import { PAYMOB_FIXTURE, startPaymobFixture } from './support/paymob-fixture-server.ts';

const databaseUrl = process.env.DATABASE_URL;
const jwtSecret = process.env.SUPABASE_JWT_SECRET ?? 'test-only-helm-jwt-secret-min-32-chars!!';
const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const OPERATOR_ID = '66666666-6666-6666-6666-666666666666';
const ADMIN_ID = '77777777-7777-7777-7777-777777777777';
const THEANNA_ID = 'adf14c9a-cbdf-4fad-8401-806a8bf98ad6';
const CHECK_IN = '2027-03-12';
const CHECK_OUT = '2027-03-15';
const TOTAL = 1_250_000;

type Json = Record<string, any>;

async function prepareDatabase(targetUrl: string) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const migrationsDir = path.join(repoRoot, 'supabase/migrations');
  const client = postgres(targetUrl, { max: 1, onnotice() {} });
  try {
    for (const file of listPlainPostgresMigrationFiles(repoRoot)) {
      await client.unsafe(readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
    await client.unsafe(readFileSync(path.join(repoRoot, 'supabase/seed.sql'), 'utf8'));
  } finally {
    await client.end({ timeout: 1 });
  }
}

test('Paymob sandbox staff quote: pending checkout settles only after verified Paymob results', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const adminDb = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_paymob_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const fixture = await startPaymobFixture();
  let db: postgres.Sql | undefined;
  let app: { close(): Promise<void> } | undefined;
  let nestClient: { end: (opts?: object) => Promise<void> } | undefined;
  const savedEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  try {
    await adminDb.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const url = new URL(databaseUrl);
    url.pathname = `/${disposableDb}`;
    const disposableUrl = url.toString();
    await prepareDatabase(disposableUrl);
    db = postgres(disposableUrl, { max: 1, onnotice() {} });
    await db`select set_config('catalog.content_write_helper', '1', false)`;
    const cityId = randomUUID();
    const destId = randomUUID();
    await db`insert into geo.cities (id, country_code, slug, name_en, name_ar) values (${cityId}::uuid, 'ID', 'qa-bali', 'QA Bali', 'بالي')`;
    await db`
      insert into catalog.destinations (id, slug, name_en, name_ar, country_code, lifecycle_status)
      values (${destId}::uuid, 'canggu', 'Canggu', 'تشانغو', 'ID', 'draft')
    `;
    await db`
      insert into catalog.places (id, destination_id, city_id, category, slug, name_en, name_ar, lifecycle_status, external_key)
      values (${THEANNA_ID}::uuid, ${destId}::uuid, ${cityId}::uuid, 'accommodation',
        'canggu--theanna-villa-and-spa-canggu', 'Theanna Villa and Spa Canggu', 'ذيعانا', 'draft', 'canggu--theanna-villa-and-spa-canggu')
    `;
    await db`
      update identity.customer_profiles
      set phone_e164 = '+201000000000', first_name = 'Demo', last_name = 'Traveler'
      where user_id = ${CUSTOMER_ID}::uuid
    `;

    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_PROVIDER: 'mock', SUPABASE_JWT_SECRET: jwtSecret,
      DATABASE_URL: disposableUrl, LOG_LEVEL: 'error', API_VERSION: 'v1',
      PAYMENT_PROVIDER: 'paymob_sandbox',
      PAYMOB_SECRET_KEY: PAYMOB_FIXTURE.secretKey,
      PAYMOB_PUBLIC_KEY: PAYMOB_FIXTURE.publicKey,
      PAYMOB_API_KEY: PAYMOB_FIXTURE.apiKey,
      PAYMOB_HMAC_SECRET: PAYMOB_FIXTURE.hmacSecret,
      PAYMOB_INTEGRATION_ID: PAYMOB_FIXTURE.integrationId,
      PAYMOB_BASE_URL: fixture.baseUrl,
      PAYMOB_CHECKOUT_URL: fixture.checkoutUrl,
      PLANNER_DETERMINISTIC_ENABLED: 'true', PHUKET_BOOKING_CHECKOUT_ENABLED: 'true',
      PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED: 'true', PLANNER_BALI_STAY_MOCK_ENABLED: 'false',
      PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED: 'false',
      HOTEL_LIVE_QUOTES_ENABLED: 'false', STORAGE_PROVIDER: 'mock',
    });
    globalThis.fetch = (input, init) => {
      const target = new URL(input instanceof Request ? input.url : String(input));
      assert.equal(target.hostname, '127.0.0.1', 'Fixture tests stay on local HTTP');
      return originalFetch(input, init);
    };

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { CLOCK_PORT } = await import('../src/infrastructure/ports/clock.port.ts');
    const { APP_ENV } = await import('../src/infrastructure/config/env.ts');
    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    (nestApp.get(CLOCK_PORT) as { now(): Date }).now = () => new Date('2026-12-20T02:00:00.000Z');
    nestClient = (nestApp.get(DRIZZLE) as { $client?: { end: (opts?: object) => Promise<void> } }).$client;
    const env = nestApp.get<import('../src/infrastructure/config/env.ts').AppEnv>(APP_ENV);
    const baseUrl = await nestApp.getUrl();
    env.PAYMOB_NOTIFICATION_URL = `${baseUrl}/v1/planner/checkout/paymob/callback`;
    env.PAYMOB_REDIRECTION_URL = `${baseUrl}/v1/planner/checkout/paymob/return`;
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });
    const administrator = await auth.issueAccessToken({ userId: ADMIN_ID, email: 'demo.admin@helm.local' });
    const call = async (route: string, token: string | null, body?: unknown, method = body ? 'POST' : 'GET') => {
      const res = await fetch(`${baseUrl}/v1${route}`, {
        method,
        headers: {
          Accept: 'application/json', 'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, json: (text ? JSON.parse(text) : {}) as Json };
    };

    const issueQuote = async (placeId = THEANNA_ID) => {
      const issued = await call('/admin/hotel-quotes', operator, {
        travelerEmail: 'demo.customer@helm.local', placeId, checkIn: CHECK_IN, checkOut: CHECK_OUT,
        adults: 2, children: 0, travelerTotalMinor: TOTAL, currency: 'EGP', includedTermsUnknown: true,
        cancellationTermsUnknown: false, cancellationTerms: 'Free until 7 days before arrival',
        expiresAt: '2027-03-01T00:00:00.000Z', internalCostMinor: 900_000, internalCostCurrency: 'EGP',
      });
      assert.equal(issued.status, 201, JSON.stringify(issued.json));
      return issued.json;
    };

    const acceptQuote = (id: string, revision = 1, token = customer) =>
      call(`/trips/hotel-quotes/${id}/accept`, token, { revision });
    const prepare = (draftId: string, key: string, token = customer) =>
      call('/planner/checkout/prepare', token, { draftId, clientRequestKey: `${key}-offer-key` });

    const prepareQuote = async (key: string) => {
      const issued = await issueQuote();
      assert.equal((await acceptQuote(issued.id)).status, 200);
      const offer = await prepare(issued.draftId, key);
      assert.equal(offer.status, 200, JSON.stringify(offer.json));
      assert.equal(offer.json.payment.dueNowMinor, TOTAL);
      assert.equal(offer.json.payment.balanceMinor, 0);
      assert.equal(offer.json.payment.mockPayment, false);
      return { draftId: issued.draftId as string, offer: offer.json };
    };

    const pay = (offer: Json, key: string) => call('/planner/checkout/pay', customer, {
      offerToken: offer.offerToken, offerFingerprint: offer.offerFingerprint, clientRequestKey: key,
    });

    const startQuote = async (key: string) => {
      const { draftId, offer } = await prepareQuote(key);
      const paid = await pay(offer, `${key}-pay-key`);
      assert.equal(paid.status, 200, JSON.stringify(paid.json));
      return { draftId, paid: paid.json, offer };
    };

    const queueHas = async (bookingId: string) => {
      const queue = await call('/admin/hotel-bookings', operator);
      return (queue.json.items as Json[]).some((item) => item.bookingId === bookingId);
    };

    await t.test('success: hosted checkout stays pending until a verified callback matches reference, amount, and currency', async () => {
      const started = await startQuote('success');
      assert.equal(started.paid.paymentAttempt.status, 'pending');
      assert.equal(started.paid.paymentStatus, 'awaiting_payment');
      assert.match(started.paid.paymentAttempt.checkoutUrl, /clientSecret=/);
      assert.equal(await queueHas(started.paid.bookingId), false);
      const replay = await call('/planner/checkout/pay', customer, {
        offerToken: started.offer.offerToken, offerFingerprint: started.offer.offerFingerprint, clientRequestKey: 'success-pay-key',
      });
      assert.equal(replay.json.paymentAttempt.merchantReference, started.paid.paymentAttempt.merchantReference);
      const mismatch = fixture.callbackBody({
        id: 1, orderId: 1, merchantReference: started.paid.paymentAttempt.merchantReference,
        amountMinor: TOTAL - 1, success: true, pending: false, refundedAmountMinor: 0,
      });
      const badAmount = await fetch(`${env.PAYMOB_NOTIFICATION_URL}?hmac=${fixture.sign({
        id: 1, orderId: 1, merchantReference: started.paid.paymentAttempt.merchantReference,
        amountMinor: TOTAL - 1, success: true, pending: false, refundedAmountMinor: 0,
      })}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(mismatch) });
      assert.equal(badAmount.status, 200);
      assert.equal((await call(`/planner/checkout/bookings/${started.paid.bookingId}`, customer)).json.paymentStatus, 'awaiting_payment');
      await fixture.complete(started.paid.paymentAttempt.merchantReference, 'success', true);
      const settled = await call(`/planner/checkout/bookings/${started.paid.bookingId}`, customer);
      assert.equal(settled.json.paymentStatus, 'paid_in_full');
      assert.equal(settled.json.amountPaidMinor, TOTAL);
      assert.equal(await queueHas(started.paid.bookingId), true);
      const traveler = await call(`/trips/demo-bookings/${started.paid.bookingId}`, customer);
      const stay = (traveler.json.services as Json[]).find((service) => service.kind === 'stay');
      assert.equal(stay.document.available, false);
    });

    await t.test('concurrent checkout keys reuse one hosted session', async () => {
      const { offer } = await prepareQuote('concurrent-checkout');
      const before = fixture.intentionCalls;
      const keys = ['checkout-key-one', 'checkout-key-one', 'checkout-key-two'];
      const first = await Promise.all(keys.map((key) => pay(offer, key)));
      assert.ok(first.every((response) => response.status === 200 || response.status === 409));
      const opened = first.find((response) => response.status === 200);
      assert.ok(opened);
      const replayed = await Promise.all(keys.map((key) => pay(offer, key)));
      for (const replay of replayed) {
        assert.equal(replay.status, 200);
        assert.equal(replay.json.bookingId, opened.json.bookingId);
        assert.equal(replay.json.paymentAttempt.merchantReference, opened.json.paymentAttempt.merchantReference);
        assert.equal(replay.json.paymentAttempt.checkoutUrl, opened.json.paymentAttempt.checkoutUrl);
        assert.equal(replay.json.paymentAttempt.reused, true);
      }
      assert.equal(fixture.intentionCalls, before + 1);
      const [row] = await db!`select count(*)::int as count from bookings.payment_intents
        where booking_id = ${opened.json.bookingId}::uuid`;
      assert.equal(row!.count, 1);
    });

    await t.test('lost hosted checkout response never creates a second intention', async () => {
      const { draftId, offer } = await prepareQuote('lost-intention');
      const before = fixture.intentionCalls;
      fixture.loseNextIntentionResponse();
      assert.equal((await pay(offer, 'lost-intention-key')).status, 409);
      assert.equal((await pay(offer, 'lost-intention-key')).status, 409);
      assert.equal((await pay(offer, 'lost-intention-other-key')).status, 409);
      assert.equal(fixture.intentionCalls, before + 1);
      const [intent] = await db!`select i.merchant_reference as reference, b.id::text as booking_id
        from bookings.payment_intents i join bookings.demo_trip_bookings b on b.id = i.booking_id
        where b.draft_id = ${draftId}::uuid`;
      assert.ok(intent?.reference);
      assert.equal(await queueHas(intent.booking_id), false);
      await fixture.complete(intent.reference, 'success', false);
      const settled = await pay(offer, 'lost-intention-other-key');
      assert.equal(settled.status, 200);
      assert.equal(settled.json.bookingId, intent.booking_id);
      assert.equal(settled.json.paymentStatus, 'paid_in_full');
      assert.equal(settled.json.paymentAttempt.status, 'succeeded');
      assert.equal(await queueHas(intent.booking_id), true);
      assert.equal(fixture.intentionCalls, before + 1);
    });

    await t.test('decline: a verified failure does not admit the stay', async () => {
      const started = await startQuote('decline');
      await fixture.complete(started.paid.paymentAttempt.merchantReference, 'decline', true);
      const view = await call(`/planner/checkout/bookings/${started.paid.bookingId}`, customer);
      assert.equal(view.json.paymentStatus, 'awaiting_payment');
      assert.equal(await queueHas(started.paid.bookingId), false);
    });

    await t.test('abandonment: an unpaid checkout stays out of the hotel queue', async () => {
      const started = await startQuote('abandon');
      const status = await call(`/planner/checkout/bookings/${started.paid.bookingId}/payment-status`, customer, {});
      assert.equal(status.json.paymentStatus, 'awaiting_payment');
      assert.equal(await queueHas(started.paid.bookingId), false);
    });

    await t.test('forged success redirect does not mark the payment successful', async () => {
      const started = await startQuote('forged');
      const forged = await fetch(`${baseUrl}/v1/planner/checkout/paymob/return?success=true&merchant_order_id=${started.paid.paymentAttempt.merchantReference}`);
      assert.equal(forged.status, 200);
      assert.equal((await forged.json() as Json).paymentUpdated, false);
      const view = await call(`/planner/checkout/bookings/${started.paid.bookingId}`, customer);
      assert.equal(view.json.paymentStatus, 'awaiting_payment');
      assert.equal(await queueHas(started.paid.bookingId), false);
    });

    await t.test('duplicate and out-of-order callbacks settle once and do not unpay a success', async () => {
      const started = await startQuote('order');
      const reference = started.paid.paymentAttempt.merchantReference as string;
      const success = await fixture.complete(reference, 'success', false);
      const post = (transaction: typeof success) => fetch(`${env.PAYMOB_NOTIFICATION_URL}?hmac=${fixture.sign(transaction)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fixture.callbackBody(transaction)),
      });
      assert.equal((await post(success)).status, 200);
      assert.equal((await post(success)).status, 200);
      assert.equal((await post({ ...success, success: false })).status, 200);
      const view = await call(`/planner/checkout/bookings/${started.paid.bookingId}`, customer);
      assert.equal(view.json.paymentStatus, 'paid_in_full');
      const queue = await call('/admin/hotel-bookings', operator);
      assert.equal((queue.json.items as Json[]).filter((item) => item.bookingId === started.paid.bookingId).length, 1);
    });

    await t.test('lost callback is recovered by status lookup', async () => {
      const started = await startQuote('lost');
      await fixture.complete(started.paid.paymentAttempt.merchantReference, 'success', false);
      const recovered = await call(`/planner/checkout/bookings/${started.paid.bookingId}/payment-status`, customer, {});
      assert.equal(recovered.json.paymentStatus, 'paid_in_full');
      assert.equal(await queueHas(started.paid.bookingId), true);
    });

    await t.test('partial and full refunds use the refund ledger', async () => {
      const started = await startQuote('refund');
      await fixture.complete(started.paid.paymentAttempt.merchantReference, 'success', true);
      const [intent] = await db!<{ id: string }[]>`
        select id::text as id from bookings.payment_intents where booking_id = ${started.paid.bookingId}::uuid and status = 'succeeded'
      `;
      const partial = await call('/admin/refunds', administrator, {
        bookingId: started.paid.bookingId, paymentIntentId: intent!.id, amountMinor: 250_000,
        reason: 'Sandbox partial refund', clientRequestKey: 'paymob-partial-refund',
      });
      assert.equal(partial.status, 200, JSON.stringify(partial.json));
      assert.equal(partial.json.refund.status, 'succeeded');
      const rest = await call('/admin/refunds', administrator, {
        bookingId: started.paid.bookingId, paymentIntentId: intent!.id, amountMinor: 1_000_000,
        reason: 'Sandbox remainder refund', clientRequestKey: 'paymob-full-refund',
      });
      assert.equal(rest.status, 200, JSON.stringify(rest.json));
      assert.equal(rest.json.refund.status, 'succeeded');
      const ledger = await call(`/admin/refunds?bookingId=${started.paid.bookingId}`, administrator);
      assert.equal(ledger.json.amountRefundedMinor, TOTAL);
    });

    await t.test('refund dispatch is serialized and requires the original charge', async () => {
      const started = await startQuote('refund-concurrent');
      const charge = await fixture.complete(started.paid.paymentAttempt.merchantReference, 'success', true);
      const bookingId = started.paid.bookingId;
      const ledger = await call(`/admin/refunds?bookingId=${bookingId}`, administrator);
      const input = { bookingId, paymentIntentId: ledger.json.charges[0].id, amountMinor: 250_000,
        reason: 'Verify refund dispatch', clientRequestKey: 'refund-concurrent-first' };
      const before = fixture.refundCalls;

      const originalId = charge.id;
      charge.id += 999;
      try {
        assert.equal((await call('/admin/refunds', administrator, input)).status, 503);
        assert.equal(fixture.refundCalls, before);
      } finally {
        charge.id = originalId;
      }

      const gate = fixture.pauseNextRefund();
      const first = call('/admin/refunds', administrator, input);
      try {
        await Promise.race([gate.received, first.then(() => { throw Error('refund did not reach provider'); })]);
        const [same, other] = await Promise.all([
          call('/admin/refunds', administrator, input),
          call('/admin/refunds', administrator, { ...input, clientRequestKey: 'refund-concurrent-second' }),
        ]);
        assert.equal(same.status, 503);
        assert.equal(other.status, 409);
        assert.equal(fixture.refundCalls, before + 1);
      } finally {
        gate.release();
      }
      const settled = await first;
      assert.equal(settled.json.refund.status, 'succeeded');
      const replay = await call('/admin/refunds', administrator, input);
      assert.equal(replay.json.refund.id, settled.json.refund.id);
      assert.equal(fixture.refundCalls, before + 1);
    });

    await t.test('unknown refund outcome is reconciled before another Paymob refund call', async () => {
      const started = await startQuote('refund-lost');
      await fixture.complete(started.paid.paymentAttempt.merchantReference, 'success', true);
      const [intent] = await db!<{ id: string }[]>`
        select id::text as id from bookings.payment_intents where booking_id = ${started.paid.bookingId}::uuid and status = 'succeeded'
      `;
      const before = fixture.refundCalls;
      fixture.loseNextRefundResponse();
      const lost = await call('/admin/refunds', administrator, {
        bookingId: started.paid.bookingId, paymentIntentId: intent!.id, amountMinor: TOTAL,
        reason: 'Sandbox refund with a lost response', clientRequestKey: 'paymob-lost-refund',
      });
      assert.equal(lost.status, 503, JSON.stringify(lost.json));
      const ledger = await call(`/admin/refunds?bookingId=${started.paid.bookingId}`, administrator);
      const open = (ledger.json.refunds as Json[]).find((row) => row.clientRequestKey === 'paymob-lost-refund');
      assert.equal(open.status, 'requested');
      const retried = await call(`/admin/refunds/${open.id}/retry`, administrator, {});
      assert.equal(retried.status, 200, JSON.stringify(retried.json));
      assert.equal(retried.json.status, 'succeeded');
      assert.equal(fixture.refundCalls, before + 1);
    });
    await t.test('Theanna pilot admits only the approved quote revision and assigned traveler', async () => {
      const approved = await issueQuote();
      const other = await issueQuote();
      assert.equal((await acceptQuote(other.id)).status, 200);
      const otherOffer = (await prepare(other.draftId, 'pilot-other')).json;
      const outsideBooking = await pay(otherOffer, 'pilot-outside-key');
      assert.equal(outsideBooking.status, 200);
      const revised = await call(`/admin/hotel-quotes/${other.id}`, operator, {
        expectedRevision: 1, checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: 2, children: 0,
        travelerTotalMinor: TOTAL, currency: 'EGP', includedTerms: 'New terms for revision two',
        includedTermsUnknown: false, cancellationTermsUnknown: true, expiresAt: '2027-03-01T00:00:00.000Z',
      }, 'PATCH');
      assert.equal(revised.status, 200);
      assert.equal(revised.json.revision, 2);

      const [otherPlace] = await db!`
        insert into catalog.places (destination_id, city_id, category, slug, name_en, name_ar, lifecycle_status)
        values (${destId}::uuid, ${cityId}::uuid, 'accommodation', 'other-villa', 'Other Villa', 'فيلا', 'draft')
        returning id::text`;
      const unrelated = await issueQuote(otherPlace!.id);
      const approval = { quoteId: approved.id, travelerId: CUSTOMER_ID, revision: 1 };
      env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED = 'false';
      try {
        assert.equal((await call('/trips/hotel-quotes', customer)).status, 404);
        env.PLANNER_THEANNA_SANDBOX_APPROVAL = { ...approval, quoteId: other.id, revision: 2 };
        assert.equal((await acceptQuote(other.id, 2)).status, 200);
        // A signature and matching price cannot settle an intention for the previous revision.
        const older = await fixture.complete(outsideBooking.json.paymentAttempt.merchantReference, 'success', true);
        const oldBookingPath = `/planner/checkout/bookings/${outsideBooking.json.bookingId}`;
        assert.equal((await call(oldBookingPath, customer)).json.paymentStatus, 'awaiting_payment');
        assert.equal((await call(oldBookingPath + '/payment-status', customer, {})).json.paymentStatus, 'awaiting_payment');
        assert.equal(await queueHas(outsideBooking.json.bookingId), false);
        env.PLANNER_THEANNA_SANDBOX_APPROVAL = { ...approval, quoteId: unrelated.id };
        assert.equal((await call(`/trips/hotel-quotes/${unrelated.id}`, customer)).status, 404);
        env.PLANNER_THEANNA_SANDBOX_APPROVAL = { ...approval, revision: 2 };
        assert.equal((await acceptQuote(approved.id)).status, 404);
        env.PLANNER_THEANNA_SANDBOX_APPROVAL = approval;

        const before = fixture.intentionCalls;
        const list = await call('/trips/hotel-quotes', customer);
        assert.deepEqual(list.json.items.map((item: Json) => item.id), [approved.id]);
        assert.deepEqual((await call('/trips/hotel-quotes', operator)).json.items, []);
        assert.equal((await call(`/trips/hotel-quotes/${approved.id}`, operator)).status, 404);
        assert.equal((await acceptQuote(approved.id, 1, operator)).status, 404);
        assert.equal((await acceptQuote(other.id)).status, 404);
        assert.equal((await call('/admin/hotel-quotes', operator, {
          travelerEmail: 'demo.customer@helm.local', placeId: THEANNA_ID, checkIn: CHECK_IN, checkOut: CHECK_OUT,
          adults: 2, children: 0, travelerTotalMinor: TOTAL, currency: 'EGP',
          includedTermsUnknown: true, cancellationTermsUnknown: true, expiresAt: '2027-03-01T00:00:00.000Z',
        })).status, 404);
        assert.equal((await call('/admin/hotel-quotes', operator)).status, 404);
        assert.equal((await prepare(approved.draftId, 'pilot-before-accept')).status, 409);
        assert.equal((await prepare(other.draftId, 'pilot-other-new')).status, 404);
        assert.equal((await pay(otherOffer, 'pilot-other-pay')).status, 404);
        const outsideCallback = await fetch(`${env.PAYMOB_NOTIFICATION_URL}?hmac=${fixture.sign(older)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(fixture.callbackBody(older)),
        });
        assert.deepEqual(await outsideCallback.json(), { settled: false });
        assert.equal(await queueHas(outsideBooking.json.bookingId), false);
        assert.equal(fixture.intentionCalls, before);

        assert.equal((await acceptQuote(approved.id, 2)).status, 409);
        assert.equal((await acceptQuote(approved.id)).status, 200);
        assert.equal((await prepare(approved.draftId, 'pilot-wrong-traveler', operator)).status, 404);
        const offer = await prepare(approved.draftId, 'pilot-approved');
        assert.equal(offer.status, 200);
        assert.equal(offer.json.payment.dueNowMinor, TOTAL);
        assert.equal(offer.json.payment.balanceMinor, 0);
        const pending = await pay(offer.json, 'pilot-approved-key');
        assert.equal(pending.status, 200);
        assert.equal(pending.json.paymentStatus, 'awaiting_payment');
        assert.equal(await queueHas(pending.json.bookingId), false);
        const reference = pending.json.paymentAttempt.merchantReference;
        const completed = await fixture.complete(reference, 'success', true);
        const repeat = await fetch(`${env.PAYMOB_NOTIFICATION_URL}?hmac=${fixture.sign(completed)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(fixture.callbackBody(completed)),
        });
        assert.deepEqual(await repeat.json(), { settled: true, reused: true });
        const replay = await pay(offer.json, 'pilot-approved-replay');
        assert.equal(replay.json.bookingId, pending.json.bookingId);
        assert.equal(replay.json.paymentStatus, 'paid_in_full');
        assert.equal(replay.json.paymentAttempt.reused, true);
        assert.equal(fixture.intentionCalls, before + 1);
        const [counts] = await db!`select
          (select count(*)::int from bookings.demo_trip_bookings where draft_id = ${approved.draftId}::uuid) as bookings,
          (select count(*)::int from bookings.payment_intents where booking_id = ${pending.json.bookingId}::uuid
            and status = 'succeeded') as payments,
          (select amount_paid_minor::int from bookings.demo_trip_bookings where id = ${pending.json.bookingId}::uuid) as charged,
          (select lifecycle_status::text from catalog.places where id = ${THEANNA_ID}::uuid) as lifecycle`;
        assert.deepEqual(counts, { bookings: 1, payments: 1, charged: TOTAL, lifecycle: 'draft' });
        const queue = await call('/admin/hotel-bookings', operator);
        assert.equal(queue.json.items.filter((row: Json) => row.bookingId === pending.json.bookingId).length, 1);
        delete env.PLANNER_THEANNA_SANDBOX_APPROVAL;
        assert.equal((await pay(offer.json, 'pilot-disabled-replay')).status, 404);
      } finally {
        delete env.PLANNER_THEANNA_SANDBOX_APPROVAL;
        env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED = 'true';
      }
    });
    await t.test('Theanna live mode rejects sandbox evidence and settles one approved EGP charge', async () => {
      const quote = await issueQuote();
      const other = await issueQuote();
      assert.equal((await acceptQuote(other.id)).status, 200);
      const sandboxOffer = await prepare(other.draftId, 'live-pilot-sandbox');
      assert.equal(sandboxOffer.status, 200);
      const sandboxBooking = await pay(sandboxOffer.json, 'live-pilot-sandbox-pay');
      assert.equal(sandboxBooking.status, 200);
      await fixture.complete(sandboxBooking.json.paymentAttempt.merchantReference, 'success', true);
      const savedProvider = env.PAYMENT_PROVIDER;
      const savedGeneralFlag = env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED;
      // The provider is a loopback fixture. Startup validation is covered by loadEnv tests.
      env.PAYMENT_PROVIDER = 'paymob_live';
      env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED = 'false';
      env.PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL = { quoteId: quote.id, travelerId: CUSTOMER_ID, revision: 1, totalMinor: TOTAL };
      try {
        const before = fixture.intentionCalls;
        assert.equal((await call(`/trips/hotel-quotes/${quote.id}`, customer)).status, 404);
        env.PLANNER_THEANNA_PAYMOB_LIVE_ENABLED = 'true';
        env.PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL.quoteId = other.id;
        const crossModeReplay = await call('/planner/checkout/pay', customer, {
          offerToken: sandboxOffer.json.offerToken, offerFingerprint: sandboxOffer.json.offerFingerprint,
          clientRequestKey: 'live-pilot-cross-mode', acknowledgeLivePayment: true,
        });
        assert.equal(crossModeReplay.status, 409);
        env.PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL.quoteId = quote.id;
        const listed = await call('/trips/hotel-quotes', customer);
        assert.deepEqual(listed.json.items.map((item: Json) => item.id), [quote.id]);
        assert.equal(listed.json.items[0].livePayment, true);
        assert.equal((await call(`/trips/hotel-quotes/${quote.id}`, operator)).status, 404);
        assert.equal((await acceptQuote(other.id)).status, 404);
        assert.equal((await acceptQuote(quote.id)).status, 200);
        const offer = await prepare(quote.draftId, 'live-pilot-approved');
        assert.equal(offer.status, 200);
        assert.equal(offer.json.payment.syntheticPricing, false);
        assert.equal(offer.json.payment.dueNowMinor, TOTAL);
        assert.equal(offer.json.payment.balanceMinor, 0);
        const payLive = (key: string) => call('/planner/checkout/pay', customer, {
          offerToken: offer.json.offerToken, offerFingerprint: offer.json.offerFingerprint,
          clientRequestKey: key, acknowledgeLivePayment: true,
        });
        assert.equal((await pay(offer.json, 'live-pilot-old-client')).status, 409);
        env.PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL.totalMinor = TOTAL + 1;
        assert.equal((await payLive('live-pilot-wrong-total')).status, 404);
        env.PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL.totalMinor = TOTAL;
        assert.equal(fixture.intentionCalls, before);

        const pending = await payLive('live-pilot-intent');
        assert.equal(pending.status, 200, JSON.stringify(pending.json));
        const bookingId = pending.json.bookingId;
        const reference = pending.json.paymentAttempt.merchantReference;
        assert.ok(Number.isInteger(fixture.latestIntentionExpiration));
        assert.ok(fixture.latestIntentionExpiration! > 0 && fixture.latestIntentionExpiration! <= env.PLANNER_PREVIEW_TTL_SECONDS);
        const statusPath = `/planner/checkout/bookings/${bookingId}/payment-status`;
        assert.equal(pending.json.paymentStatus, 'awaiting_payment');
        assert.equal((await payLive('live-pilot-retry')).json.paymentAttempt.merchantReference, reference);
        assert.equal(fixture.intentionCalls, before + 1);
        assert.equal(await queueHas(bookingId), false);

        const sandboxResult = await fixture.complete(reference, 'success', true);
        const callback = (event: typeof sandboxResult) => fetch(`${env.PAYMOB_NOTIFICATION_URL}?hmac=${fixture.sign(event)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fixture.callbackBody(event)),
        });
        assert.equal((await call(statusPath, customer, {})).json.paymentStatus, 'awaiting_payment');
        // A signed live-looking event cannot settle when authenticated inquiry reports a sandbox result.
        assert.deepEqual(await (await callback({ ...sandboxResult, isLive: true })).json(), { settled: false });
        const liveResult = await fixture.complete(reference, 'success', false, true);
        const orderId = liveResult.orderId;
        liveResult.orderId += 999;
        assert.deepEqual(await (await callback(liveResult)).json(), { settled: false });
        liveResult.orderId = orderId;

        env.PLANNER_THEANNA_PAYMOB_LIVE_ENABLED = 'false';
        assert.equal((await payLive('live-pilot-stopped')).status, 404);
        const settled = await callback(liveResult);
        assert.deepEqual(await settled.json(), { settled: true, reused: false });
        const repeated = await Promise.all([callback(liveResult), callback(liveResult)]);
        for (const reply of repeated) assert.deepEqual(await reply.json(), { settled: true, reused: true });
        assert.equal(await queueHas(bookingId), true);
        const [charge] = await db!`select id::text as id, provider, status from bookings.payment_intents
          where booking_id = ${bookingId}::uuid`;
        assert.equal(charge?.provider, 'paymob_live');
        assert.equal(charge?.status, 'succeeded');
        const [totals] = await db!`select (select count(*)::int from bookings.demo_trip_bookings
          where draft_id = ${quote.draftId}::uuid) as bookings,
          (select count(*)::int from bookings.payment_intents where booking_id = ${bookingId}::uuid) as intents,
          (select amount_paid_minor::int from bookings.demo_trip_bookings where id = ${bookingId}::uuid) as paid,
          (select lifecycle_status::text from catalog.places where id = ${THEANNA_ID}::uuid) as lifecycle`;
        assert.deepEqual(totals, { bookings: 1, intents: 1, paid: TOTAL, lifecycle: 'draft' });

        const refundInput = { bookingId, paymentIntentId: charge!.id, amountMinor: 250_000,
          reason: 'Verify live refund against the provider fixture', clientRequestKey: 'paymob-live-fixture-refund' };
        const refundCalls = fixture.refundCalls;
        fixture.loseNextRefundResponse();
        assert.equal((await call('/admin/refunds', administrator, refundInput)).status, 503);
        const replay = await call('/admin/refunds', administrator, refundInput);
        assert.equal(replay.json.refund.status, 'succeeded');
        assert.equal(replay.json.refund.provider, 'paymob_live');
        assert.equal(fixture.refundCalls, refundCalls + 1);
      } finally {
        delete env.PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL;
        env.PLANNER_THEANNA_PAYMOB_LIVE_ENABLED = 'false';
        env.PAYMENT_PROVIDER = savedProvider;
        env.PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED = savedGeneralFlag;
      }
    });
  } finally {
    globalThis.fetch = originalFetch;
    await app?.close().catch(() => undefined);
    await nestClient?.end({ timeout: 1 }).catch(() => undefined);
    await db?.end({ timeout: 1 }).catch(() => undefined);
    await fixture.close().catch(() => undefined);
    await adminDb.unsafe(`drop database if exists "${disposableDb}" with (force)`).catch(() => undefined);
    await adminDb.end({ timeout: 1 }).catch(() => undefined);
    process.env = savedEnv;
  }
});
