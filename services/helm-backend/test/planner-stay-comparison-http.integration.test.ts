/**
 * Planner whole-stay comparison of exact-unit offers through the staff HTTP route.
 * Disposable Postgres database with synthetic fixtures. Skips when DATABASE_URL is not set.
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

const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const OPERATOR_ID = '66666666-6666-6666-6666-666666666666';

type Json = Record<string, any>;

async function httpJson(baseUrl: string, route: string, token: string | null, body: unknown) {
  const res = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as Json };
}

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

async function publish(client: postgres.Sql, table: 'catalog.places', id: string) {
  for (const status of ['pending_verification', 'verified', 'approved', 'published'] as const) {
    await client.unsafe(
      `update ${table}
       set lifecycle_status = $2::catalog.lifecycle_status,
           published_at = case when $2 = 'published' then now() else published_at end
       where id = $1::uuid`,
      [id, status],
    );
  }
}

test('planner stay comparison: verified villa against the rooms the party needs', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_stay_compare_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let fixture: postgres.Sql | undefined;
  let app: { getUrl(): Promise<string>; close(): Promise<void>; get<T>(token: unknown): T } | undefined;
  let nestClient: { end: (opts?: object) => Promise<void> } | undefined;
  let primaryError: unknown;

  try {
    await admin.unsafe(`create database "${disposableDb}" template template0 encoding 'UTF8'`);
    const url = new URL(databaseUrl);
    url.pathname = `/${disposableDb}`;
    const disposableUrl = url.toString();
    await prepareDatabase(disposableUrl);

    fixture = postgres(disposableUrl, { max: 1, onnotice() {} });
    await fixture`select set_config('catalog.content_write_helper', '1', false)`;
    await fixture`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2), ('THB', 'Thai Baht', 'بات', 2)
      on conflict (code) do nothing
    `;
    const [phuket] = await fixture<{ id: string }[]>`
      select id::text from catalog.destinations
      where slug = 'phuket' and catalog.destination_ancestry_is_public(id)
    `;
    assert.ok(phuket, 'seeded Phuket destination');
    const destId = phuket.id;
    const resortId = randomUUID();
    const mixedId = randomUUID();
    const unit = {
      villa: randomUUID(),
      room: randomUUID(),
      unverifiedVilla: randomUUID(),
      gapRoom: randomUUID(),
      taxRoom: randomUUID(),
      profileOnly: randomUUID(),
      thbRoom: randomUUID(),
      usdVilla: randomUUID(),
    };
    const offer = Object.fromEntries(Object.keys(unit).map((key) => [key, randomUUID()])) as Record<keyof typeof unit, string>;

    await fixture`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values
        (${resortId}::uuid, ${destId}::uuid, 'accommodation', 'qa-kata-resort', 'QA Kata Resort', 'منتجع', 'draft'),
        (${mixedId}::uuid, ${destId}::uuid, 'accommodation', 'qa-mixed-currency', 'QA Mixed Currency', 'فندق', 'draft')
    `;
    await publish(fixture, 'catalog.places', resortId);
    await publish(fixture, 'catalog.places', mixedId);
    await fixture`
      insert into catalog.accommodation_units (
        id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
      ) values
        (${unit.villa}::uuid, ${resortId}::uuid, 'pool-villa', 'Three-Bedroom Pool Villa', 'فيلا', 'whole_unit', 6, 6, 2),
        (${unit.room}::uuid, ${resortId}::uuid, 'deluxe-room', 'Deluxe Room', 'غرفة', 'room', 2, 2, 0),
        (${unit.unverifiedVilla}::uuid, ${resortId}::uuid, 'garden-villa', 'Garden Villa', 'فيلا', 'whole_unit', 6, 6, 2),
        (${unit.gapRoom}::uuid, ${resortId}::uuid, 'gap-room', 'Partly Priced Room', 'غرفة', 'room', 2, 2, 0),
        (${unit.taxRoom}::uuid, ${resortId}::uuid, 'tax-room', 'Unknown Tax Room', 'غرفة', 'room', 2, 2, 0),
        (${unit.profileOnly}::uuid, ${resortId}::uuid, 'profile-room', 'Profile Only Room', 'غرفة', 'room', 2, 2, 0),
        (${unit.thbRoom}::uuid, ${mixedId}::uuid, 'thb-room', 'Baht Room', 'غرفة', 'room', 2, 2, 0),
        (${unit.usdVilla}::uuid, ${mixedId}::uuid, 'usd-villa', 'Dollar Villa', 'فيلا', 'whole_unit', 6, 6, 2)
    `;

    const [identity] = await fixture<{ id: string }[]>`
      insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value, evidence_state, source_type, source_url, retrieved_on, verified_at)
      values (${unit.villa}::uuid, 'exact_unit_identity', '{"unitName":"Three-Bedroom Pool Villa"}', 'verified', 'official_website', 'https://example.test/kata/villa', '2026-12-18', '2026-12-18')
      returning id::text
    `;
    const [pool] = await fixture<{ id: string }[]>`
      insert into catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, claimed_value, evidence_state, source_type, source_url, retrieved_on, verified_at)
      values (${unit.villa}::uuid, 'pool_access', '{"poolAccess":"private_exclusive"}', 'verified', 'direct_confirmation', 'https://example.test/kata/villa', '2026-12-18', '2026-12-18')
      returning id::text
    `;
    await fixture`
      update catalog.accommodation_units
      set pool_access = 'private_exclusive', pool_evidence_id = ${pool!.id}::uuid, exact_unit_evidence_id = ${identity!.id}::uuid
      where id = ${unit.villa}::uuid
    `;

    const offerRows = (Object.keys(unit) as (keyof typeof unit)[])
      .filter((key) => key !== 'profileOnly')
      .map((key) => ({ id: offer[key], unitId: unit[key], code: `${key}-bar` }));
    for (const row of offerRows) {
      await fixture`
        insert into pricing.offers (id, subject_kind, accommodation_unit_id, code, name_en, availability_status)
        values (${row.id}::uuid, 'accommodation_unit', ${row.unitId}::uuid, ${row.code}, ${row.code}, 'available')
      `;
    }
    const rate = (
      offerId: string,
      occupancy: string,
      amount: number,
      currency: string,
      opts: { origin?: string; tax?: string; until?: string } = {},
    ) => {
      const origin = opts.origin ?? 'research_import';
      const confirmed = origin === 'supplier_confirmed';
      return fixture!`
        insert into pricing.offer_rate_versions (
          offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
          amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
          rate_origin, source_ref, verified_at
        ) values (
          ${offerId}::uuid, 1, 'base', 'unit', ${occupancy}, 'per_night',
          ${confirmed ? 'supplier_provided' : 'sampled_estimate'}::pricing.rate_amount_kind,
          ${amount}, ${currency}, ${opts.tax ?? 'inclusive'}::pricing.tax_inclusion,
          '2027-09-01', ${opts.until ?? '2027-10-01'}::date,
          ${origin}, 'qa:synthetic', ${confirmed ? '2026-12-18' : null}::date
        )
      `;
    };
    await rate(offer.villa, '4a', 9000, 'THB');
    await rate(offer.room, '2a', 2500, 'THB', { origin: 'supplier_confirmed' });
    await rate(offer.unverifiedVilla, '4a', 8000, 'THB');
    await rate(offer.gapRoom, '2a', 1500, 'THB', { until: '2027-09-03' });
    await rate(offer.taxRoom, '2a', 1000, 'THB', { tax: 'unknown' });
    await rate(offer.thbRoom, '2a', 2000, 'THB');
    await rate(offer.usdVilla, '4a', 200, 'USD');

    // Whole-unit rates stored under generic codes.
    const genericId = randomUUID();
    const g = {
      wholeVilla: randomUUID(),
      anyVilla: randomUUID(),
      conflictVilla: randomUUID(),
      manualVilla: randomUUID(),
      anyRoom: randomUUID(),
    };
    const gOffer = Object.fromEntries(Object.keys(g).map((key) => [key, randomUUID()])) as Record<keyof typeof g, string>;
    await fixture`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${genericId}::uuid, ${destId}::uuid, 'accommodation', 'qa-generic-codes', 'QA Generic Codes', 'فلل', 'draft')
    `;
    await publish(fixture, 'catalog.places', genericId);
    await fixture`
      insert into catalog.accommodation_units (
        id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
      ) values
        (${g.wholeVilla}::uuid, ${genericId}::uuid, 'whole-villa', 'Whole Code Villa', 'فيلا', 'whole_unit', 6, 6, 2),
        (${g.anyVilla}::uuid, ${genericId}::uuid, 'any-villa', 'Any Code Villa', 'فيلا', 'whole_unit', 6, 6, 2),
        (${g.conflictVilla}::uuid, ${genericId}::uuid, 'conflict-villa', 'Conflicting Codes Villa', 'فيلا', 'whole_unit', 6, 6, 2),
        (${g.manualVilla}::uuid, ${genericId}::uuid, 'manual-villa', 'Manual Override Villa', 'فيلا', 'whole_unit', 6, 6, 2),
        (${g.anyRoom}::uuid, ${genericId}::uuid, 'any-room', 'Any Code Room', 'غرفة', 'room', 2, 2, 0)
    `;
    for (const key of Object.keys(g) as (keyof typeof g)[]) {
      await fixture`
        insert into pricing.offers (id, subject_kind, accommodation_unit_id, code, name_en, availability_status)
        values (${gOffer[key]}::uuid, 'accommodation_unit', ${g[key]}::uuid, ${`${key}-bar`}, ${key}, 'available')
      `;
    }
    await rate(gOffer.wholeVilla, 'whole', 7000, 'THB');
    await rate(gOffer.anyVilla, 'any', 6500, 'THB');
    await rate(gOffer.conflictVilla, '4a', 9500, 'THB', { until: '2027-09-03' });
    await rate(gOffer.conflictVilla, 'whole', 7000, 'THB');
    await rate(gOffer.conflictVilla, 'any', 6000, 'THB');
    await rate(gOffer.manualVilla, '4a', 9000, 'THB', { origin: 'supplier_confirmed' });
    await rate(gOffer.anyRoom, 'any', 1200, 'THB');
    await fixture`
      select * from pricing.approve_manual_override(
        ${g.manualVilla}::uuid, ${gOffer.manualVilla}::uuid, 'base', 'unit'::pricing.party_basis, 'whole',
        'per_night'::pricing.price_unit, 'supplier_provided'::pricing.rate_amount_kind, 8000, 'THB',
        'inclusive'::pricing.tax_inclusion, '2027-09-01'::date, '2027-10-01'::date,
        'Negotiated whole-villa rate for September', '77777777-7777-7777-7777-777777777777'::uuid,
        'contract:qa-sept', null
      )
    `;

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
    process.env.NOTIFY_PROVIDER = 'console';
    process.env.PLANNER_DETERMINISTIC_ENABLED = 'true';
    process.env.PLANNER_STAY_COMPARISON_ENABLED = 'true';
    process.env.HOTEL_LIVE_QUOTES_ENABLED = 'false';

    const { NestFactory } = await import('@nestjs/core');
    const { AppModule } = await import('../src/app.module.ts');
    const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
    const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
    const { APP_ENV } = await import('../src/infrastructure/config/env.ts');

    const nestApp = await NestFactory.create(AppModule, { logger: false });
    nestApp.setGlobalPrefix('v1');
    await nestApp.listen(0, '127.0.0.1');
    app = nestApp;
    nestClient = (nestApp.get(DRIZZLE) as { $client?: { end: (opts?: object) => Promise<void> } }).$client;
    const env = nestApp.get(APP_ENV) as { PLANNER_STAY_COMPARISON_ENABLED: string };

    const baseUrl = await nestApp.getUrl();
    const auth = nestApp.get(MockAuthAdapter);
    const customer = await auth.issueAccessToken({ userId: CUSTOMER_ID, email: 'demo.customer@helm.local' });
    const operator = await auth.issueAccessToken({ userId: OPERATOR_ID, email: 'demo.operator@helm.local' });
    const route = '/v1/admin/planner/stay-comparison';
    const request = { destination: 'phuket', checkIn: '2027-09-01', checkOut: '2027-09-04', adults: 4, placeId: resortId };
    const byUnit = (json: Json) => new Map<string, Json>((json.options as Json[]).map((option) => [option.unitId, option]));

    // --- Access and validation ----------------------------------------------
    assert.equal((await httpJson(baseUrl, route, null, request)).status, 401);
    assert.equal((await httpJson(baseUrl, route, customer, request)).status, 403);
    const badDates = await httpJson(baseUrl, route, operator, { ...request, checkOut: '2027-09-01' });
    assert.equal(badDates.status, 400, JSON.stringify(badDates.json));
    env.PLANNER_STAY_COMPARISON_ENABLED = 'false';
    assert.equal((await httpJson(baseUrl, route, operator, request)).status, 404);
    env.PLANNER_STAY_COMPARISON_ENABLED = 'true';

    // --- One villa against the rooms four adults need -------------------------
    const all = await httpJson(baseUrl, route, operator, request);
    assert.equal(all.status, 200, JSON.stringify(all.json));
    assert.equal(all.json.priceSource, 'exact_unit_offer_rates');
    assert.equal(all.json.propertyLevelQuotesIncluded, false);
    assert.deepEqual(all.json.party, { adults: 4, children: 0 });
    assert.deepEqual(all.json.excluded, [{ unitId: unit.profileOnly, placeId: resortId, reason: 'no_exact_unit_offer' }]);
    const options = byUnit(all.json);
    assert.equal(options.size, 5);

    const villa = options.get(unit.villa)!;
    assert.equal(villa.basis, 'whole_unit_for_party_and_stay');
    assert.equal(villa.unitsNeeded, 1);
    assert.equal(villa.occupancyCode, '4a');
    assert.equal(villa.totalAmount, '27000.00');
    assert.equal(villa.currency, 'THB');
    assert.equal(villa.priceKind, 'estimate');
    assert.equal(villa.verifiedPrivatePoolVilla, true);
    assert.equal(villa.reservable, false);
    assert.ok(villa.blockers.includes('supplier_confirmation_required'));

    const room = options.get(unit.room)!;
    assert.equal(room.basis, 'rooms_for_party_and_stay');
    assert.equal(room.unitsNeeded, 2);
    assert.equal(room.occupancyCode, '2a');
    assert.equal(room.totalAmount, '15000.00');
    assert.equal(room.priceKind, 'supplier_confirmed');
    assert.equal(room.reservable, true);
    assert.equal(room.verifiedPrivatePoolVilla, false);

    const unverified = options.get(unit.unverifiedVilla)!;
    assert.equal(unverified.totalAmount, '24000.00');
    assert.equal(unverified.verifiedPrivatePoolVilla, false);

    const gap = options.get(unit.gapRoom)!;
    assert.equal(gap.totalAmount, null);
    assert.equal(gap.priceKind, 'unknown');
    assert.equal(gap.comparable, false);
    assert.ok(gap.blockers.includes('missing_rate:2027-09-03'), JSON.stringify(gap.blockers));

    const tax = options.get(unit.taxRoom)!;
    assert.equal(tax.taxStatus, 'unknown');
    assert.equal(tax.comparable, false);
    assert.ok(tax.blockers.includes('tax_unknown'));

    assert.deepEqual(all.json.ranked, [unit.room, unit.unverifiedVilla, unit.villa]);
    assert.equal(all.json.cheapestUnitId, unit.room);
    assert.equal(all.json.supplierConfirmationRequired, false);
    assert.deepEqual(all.json.blockers, []);

    // Every priced line comes from the unit's own offer rate rows.
    for (const option of all.json.options as Json[]) {
      for (const line of option.lines as Json[]) {
        const [owner] = await fixture`
          select o.accommodation_unit_id::text as unit_id
          from pricing.offer_rate_versions r join pricing.offers o on o.id = r.offer_id
          where r.id = ${line.rateVersionId}::uuid
        `;
        assert.equal(owner?.unit_id, option.unitId);
      }
    }

    // --- Private-pool villa request ---------------------------------------------
    const villaOnly = await httpJson(baseUrl, route, operator, { ...request, requirePrivatePoolVilla: true });
    assert.equal(villaOnly.status, 200, JSON.stringify(villaOnly.json));
    assert.deepEqual(villaOnly.json.ranked, [unit.villa]);
    assert.equal(villaOnly.json.supplierConfirmationRequired, true);
    const villaOptions = byUnit(villaOnly.json);
    assert.ok(villaOptions.get(unit.room)!.blockers.includes('room_is_not_a_private_pool_villa'));
    assert.equal(villaOptions.get(unit.room)!.eligible, false);
    assert.ok(villaOptions.get(unit.unverifiedVilla)!.blockers.includes('not_verified_private_pool_villa'));
    assert.equal(villaOptions.get(unit.unverifiedVilla)!.eligible, false);

    // --- Mixed currencies are not ranked --------------------------------------
    const mixed = await httpJson(baseUrl, route, operator, { ...request, placeId: mixedId });
    assert.equal(mixed.status, 200, JSON.stringify(mixed.json));
    const mixedOptions = byUnit(mixed.json);
    assert.equal(mixedOptions.get(unit.thbRoom)!.totalAmount, '12000.00');
    assert.equal(mixedOptions.get(unit.thbRoom)!.currency, 'THB');
    assert.equal(mixedOptions.get(unit.usdVilla)!.totalAmount, '600.00');
    assert.equal(mixedOptions.get(unit.usdVilla)!.currency, 'USD');
    assert.deepEqual(mixed.json.ranked, []);
    assert.equal(mixed.json.cheapestUnitId, null);
    assert.deepEqual(mixed.json.blockers, ['mixed_currency_comparison']);
    assert.equal(mixed.json.supplierConfirmationRequired, true);

    // --- Whole-unit rates under generic codes -------------------------------------
    const generic = await httpJson(baseUrl, route, operator, { ...request, placeId: genericId });
    assert.equal(generic.status, 200, JSON.stringify(generic.json));
    const gOptions = byUnit(generic.json);
    const codes = (option: Json) => (option.lines as Json[]).filter((l) => l.component === 'base').map((l) => l.occupancyCode);

    const wholeVilla = gOptions.get(g.wholeVilla)!;
    assert.equal(wholeVilla.unitsNeeded, 1);
    assert.equal(wholeVilla.totalAmount, '21000.00');
    assert.deepEqual(codes(wholeVilla), ['whole', 'whole', 'whole']);
    assert.ok((wholeVilla.lines as Json[]).every((l) => l.quantity === 1));
    assert.equal(wholeVilla.priceKind, 'estimate');

    const anyVilla = gOptions.get(g.anyVilla)!;
    assert.equal(anyVilla.totalAmount, '19500.00');
    assert.deepEqual(codes(anyVilla), ['any', 'any', 'any']);

    // Party rate wins where present; where only disagreeing generic rates remain, the night is unpriced.
    const conflict = gOptions.get(g.conflictVilla)!;
    assert.deepEqual(codes(conflict), ['4a', '4a']);
    assert.equal(conflict.totalAmount, null);
    assert.equal(conflict.comparable, false);
    assert.ok(conflict.blockers.includes('ambiguous_rate:2027-09-03'), JSON.stringify(conflict.blockers));
    assert.ok(!conflict.blockers.some((b: string) => b.startsWith('missing_rate')));

    // The approved manual override under `whole` beats the supplier-confirmed party rate.
    const manualVilla = gOptions.get(g.manualVilla)!;
    assert.equal(manualVilla.totalAmount, '24000.00');
    assert.deepEqual(codes(manualVilla), ['whole', 'whole', 'whole']);
    assert.equal(manualVilla.manualOverrideLines, 3);
    assert.equal(manualVilla.priceKind, 'estimate');
    assert.equal(manualVilla.reservable, false);

    // Rooms still look up only the per-room party code.
    const anyRoom = gOptions.get(g.anyRoom)!;
    assert.equal(anyRoom.unitsNeeded, 2);
    assert.equal(anyRoom.totalAmount, null);
    assert.ok(anyRoom.blockers.includes('missing_rate:2027-09-01'));
    assert.deepEqual(generic.json.ranked, [g.anyVilla, g.wholeVilla, g.manualVilla]);

    // Unverified whole units stay out of a private-pool villa request.
    const genericVillaOnly = await httpJson(baseUrl, route, operator, { ...request, placeId: genericId, requirePrivatePoolVilla: true });
    assert.equal(genericVillaOnly.status, 200, JSON.stringify(genericVillaOnly.json));
    assert.deepEqual(genericVillaOnly.json.ranked, []);
    assert.ok(byUnit(genericVillaOnly.json).get(g.wholeVilla)!.blockers.includes('not_verified_private_pool_villa'));

    // Dates past the generic rate window are missing, not filled.
    const lateStay = await httpJson(baseUrl, route, operator, {
      ...request, placeId: genericId, checkIn: '2027-09-29', checkOut: '2027-10-02',
    });
    assert.equal(lateStay.status, 200, JSON.stringify(lateStay.json));
    const lateWhole = byUnit(lateStay.json).get(g.wholeVilla)!;
    assert.equal(lateWhole.totalAmount, null);
    assert.deepEqual(codes(lateWhole), ['whole', 'whole']);
    assert.ok(lateWhole.blockers.includes('missing_rate:2027-10-01'));

    // A party the villa cannot hold is not priced through a generic code.
    const crowd = await httpJson(baseUrl, route, operator, { ...request, placeId: genericId, adults: 8 });
    assert.equal(crowd.status, 200, JSON.stringify(crowd.json));
    const crowdWhole = byUnit(crowd.json).get(g.wholeVilla)!;
    assert.equal(crowdWhole.eligible, false);
    assert.equal(crowdWhole.totalAmount, null);
    assert.ok(crowdWhole.blockers.includes('party_exceeds_unit_occupancy'));
    assert.deepEqual(codes(crowdWhole), []);
    assert.deepEqual(crowd.json.ranked, []);

    // --- Children need verified age eligibility, as in the planner ---------------
    const family = await httpJson(baseUrl, route, operator, { ...request, adults: 2, childrenAges: [8] });
    assert.equal(family.status, 200, JSON.stringify(family.json));
    assert.deepEqual(family.json.options, []);
    assert.deepEqual(family.json.blockers, ['no_eligible_stay']);
    assert.ok(
      (family.json.limitations as Json[]).some((l) => l.code === 'verification_required' && l.field === 'restrictions.minAgeYears'),
      JSON.stringify(family.json.limitations),
    );
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    const cleanupErrors: unknown[] = [];
    await app?.close().catch((error) => cleanupErrors.push(error));
    await nestClient?.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    await fixture?.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    await admin
      .unsafe(`drop database if exists "${disposableDb}" with (force)`)
      .catch((error) => cleanupErrors.push(error));
    await admin.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    if (!primaryError && cleanupErrors.length > 0) throw cleanupErrors[0];
  }
});
