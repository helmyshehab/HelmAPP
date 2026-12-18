/**
 * Stored public rate observations through the staff HTTP preview, and their exclusion from
 * monthly profiles, stay comparison, and estimates.
 * Disposable Postgres database with fixtures copied from the Uluwatu research ledger.
 * Skips when DATABASE_URL is not set.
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

const RMS_SOURCE_URL = 'https://bookings12.rmscloud.com/Rates/Index/14236/173/?A=2027-03-12&Ad=2&D=2027-03-15';
const RMS_RESOLVED_URL = 'https://ibe12.rmscloud.com/14236/173?A=03/12/2027&D=03/15/2027&Ad=2&execute=true';
const USV_TERMS_URL = 'https://uluwatusurfvillas.com/terms-and-conditions/';
const OBSERVED_AT = '2026-12-18T11:05:18Z';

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

async function publish(client: postgres.Sql, id: string) {
  for (const status of ['pending_verification', 'verified', 'approved', 'published'] as const) {
    await client.unsafe(
      `update catalog.places
       set lifecycle_status = $2::catalog.lifecycle_status,
           published_at = case when $2 = 'published' then now() else published_at end
       where id = $1::uuid`,
      [id, status],
    );
  }
}

function rejectsWithConstraint(constraint: string) {
  return (error: unknown) => {
    const e = error as { code?: string; constraint_name?: string };
    assert.equal(e.code, '23514', String(error));
    assert.equal(e.constraint_name, constraint);
    return true;
  };
}

function rejectsWithOneOf(constraints: string[]) {
  return (error: unknown) => {
    const e = error as { code?: string; constraint_name?: string };
    assert.equal(e.code, '23514', String(error));
    assert.ok(constraints.includes(e.constraint_name ?? ''), `unexpected constraint ${e.constraint_name}`);
    return true;
  };
}

test('public rate observations: staff preview only, never monthly profiles, stay ranking, or estimates', { timeout: 600_000 }, async (t) => {
  if (!databaseUrl) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const admin = postgres(databaseUrl, { max: 1, onnotice() {} });
  const disposableDb = `helm_qa_public_obs_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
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
    const db = fixture;
    await db`select set_config('catalog.content_write_helper', '1', false)`;
    await db`
      insert into pricing.currencies (code, name_en, name_ar, minor_units)
      values ('USD', 'US Dollar', 'دولار', 2) on conflict (code) do nothing
    `;
    const [phuket] = await db<{ id: string }[]>`
      select id::text from catalog.destinations where slug = 'phuket' and catalog.destination_ancestry_is_public(id)
    `;
    assert.ok(phuket, 'seeded destination');

    const placeId = randomUUID();
    const unit = {
      meru: randomUUID(),
      nila: randomUUID(),
      manis: randomUUID(),
      synthetic: randomUUID(),
      legacy: randomUUID(),
    };
    await db`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${placeId}::uuid, ${phuket.id}::uuid, 'accommodation', 'qa-usv-fixture', 'QA USV Fixture', 'فلل', 'draft')
    `;
    await publish(db, placeId);
    await db`
      insert into catalog.accommodation_units (id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children)
      values
        (${unit.meru}::uuid, ${placeId}::uuid, 'cliff-front-1-meru', 'Cliff Front 1 - Meru', 'فيلا', 'whole_unit', 6, 6, 2),
        (${unit.nila}::uuid, ${placeId}::uuid, 'ocean-view-5-nila', 'Ocean View 5 - Nila', 'فيلا', 'whole_unit', 4, 4, 2),
        (${unit.manis}::uuid, ${placeId}::uuid, 'jungle-view-27-manis', 'Jungle View 27 - Manis', 'فيلا', 'whole_unit', 4, 4, 2),
        (${unit.synthetic}::uuid, ${placeId}::uuid, 'synthetic-complete', 'Synthetic Complete-Fee Villa', 'فيلا', 'whole_unit', 4, 4, 2),
        (${unit.legacy}::uuid, ${placeId}::uuid, 'legacy-sampled', 'Legacy Sampled Villa', 'فيلا', 'whole_unit', 4, 4, 2)
    `;

    const terms = JSON.stringify({
      ratePlanCancellation: {
        status: 'confirmed',
        summary: 'If Reservation cancelled less than 30 days prior to arrival payments are non-refundable',
        sourceUrl: RMS_RESOLVED_URL,
        ratePlanName: 'Villa Only',
      },
      propertyGeneralTerms: {
        status: 'conflict',
        summary: 'All payments non-refundable; 50% deposit more than 1 month ahead, balance charged 30 days before check-in',
        sourceUrl: USV_TERMS_URL,
        ratePlanName: null,
      },
    });
    const extras = JSON.stringify([{ label: 'Breakfast and experiences available separately', amount: null, currency: null }]);
    const insertExact = (o: {
      unitId: string; subtotal: string | null; tax: string | null; total: string;
      fees: 'complete' | 'incomplete' | 'unknown'; ratePlan?: string; source?: string;
      termsJson?: string; extrasJson?: string; availability?: string | null;
    }) => db`
      insert into pricing.rate_observations (
        accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
        tax_inclusion, is_comparable, noncomparable_reason, source_url, observation_scope, rate_plan_name,
        check_in, check_out, adults, children, observed_at, resolved_source_url,
        displayed_subtotal, tax_and_service_amount, displayed_total, mandatory_fee_completeness,
        availability_shown, optional_extras, terms
      ) values (
        ${o.unitId}::uuid, '2026-12-18', '2026-12-01', '2a', 'per_stay', ${o.total}, 'USD',
        'inclusive', false, 'research_public_observation', ${o.source ?? RMS_SOURCE_URL}, 'exact_unit_stay',
        ${o.ratePlan ?? 'Villa Only'}, '2027-03-12', '2027-03-15', 2, 0, ${OBSERVED_AT}::timestamptz,
        ${o.source ? null : RMS_RESOLVED_URL},
        ${o.subtotal}, ${o.tax}, ${o.total}, ${o.fees}, ${o.availability === undefined ? 'Only 1 left' : o.availability},
        ${o.extrasJson ?? extras}::text::jsonb, ${o.termsJson ?? terms}::text::jsonb
      ) returning id::text
    `;

    // RMS shows "Additional rates and fees may apply": fee completeness is unknown.
    const [meruObs] = await insertExact({ unitId: unit.meru, subtotal: '2775.00', tax: '582.75', total: '3357.75', fees: 'unknown' });
    const [nilaObs] = await insertExact({ unitId: unit.nila, subtotal: '2250.00', tax: '472.50', total: '2722.50', fees: 'unknown' });
    const [manisObs] = await insertExact({ unitId: unit.manis, subtotal: '1875.00', tax: '393.75', total: '2268.75', fees: 'unknown' });
    // Synthetic only: confirmed fee completeness, used to exercise ranking.
    const [syntheticObs] = await insertExact({
      unitId: unit.synthetic, subtotal: null, tax: null, total: '2000.00', fees: 'complete',
      ratePlan: 'Synthetic Room Only', source: 'https://example.test/synthetic', termsJson: '{}', extrasJson: '[]', availability: null,
    });
    await db`
      update pricing.rate_observations
      set rate_access = 'public', rate_access_statement = 'Synthetic public rate',
          rate_access_source_url = 'https://example.test/synthetic',
          rate_restriction_status = 'verified', rate_restriction_statement = 'Synthetic: no restrictions shown',
          rate_restriction_source_url = 'https://example.test/synthetic'
      where id = ${syntheticObs!.id}::uuid
    `;

    // --- Canggu fixtures (data/research/canggu-pilot-2027-03) plus synthetic single-blocker rows ---
    const cangguPlaceId = randomUUID();
    const cu = {
      ametis: randomUUID(), theanna: randomUUID(), baliDream: randomUUID(), eastin: randomUUID(), synthetic: randomUUID(),
    };
    await db`
      insert into catalog.places (id, destination_id, category, slug, name_en, name_ar, lifecycle_status)
      values (${cangguPlaceId}::uuid, ${phuket.id}::uuid, 'accommodation', 'qa-canggu-fixture', 'QA Canggu Fixture', 'فلل', 'draft')
    `;
    await publish(db, cangguPlaceId);
    await db`
      insert into catalog.accommodation_units (id, place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children)
      values
        (${cu.ametis}::uuid, ${cangguPlaceId}::uuid, 'ametis-premiere-villa', 'Ametis Premiere Villa', 'فيلا', 'whole_unit', 2, 2, 0),
        (${cu.theanna}::uuid, ${cangguPlaceId}::uuid, 'theanna-aine', 'Theanna Aine', 'فيلا', 'whole_unit', 2, 2, 0),
        (${cu.baliDream}::uuid, ${cangguPlaceId}::uuid, 'bali-dream-1br', 'Bali Dream 1BR Pool Villa', 'فيلا', 'whole_unit', 2, 2, 0),
        (${cu.eastin}::uuid, ${cangguPlaceId}::uuid, 'eastin-deluxe-king', 'Eastin Deluxe King', 'غرفة', 'room', 3, 3, 1),
        (${cu.synthetic}::uuid, ${cangguPlaceId}::uuid, 'synthetic-public-room', 'Synthetic Public Room', 'غرفة', 'room', 2, 2, 0)
    `;

    const AMETIS_URL = 'https://be.synxis.com/?adult=2&arrive=2027-03-12&chain=10237&child=0&currency=IDR&depart=2027-03-15&hotel=98451&level=hotel&locale=en-US&rooms=1';
    const THEANNA_URL = 'https://theannavillaeco.reserve-online.net/?lang=en&checkin=2027-03-12&nights=3&rooms=1&adults=2&children=0';
    const BALI_DREAM_URL = 'https://book-directonline.com/properties/thebalidreamvillaresortcanggu?locale=en&checkInDate=2027-03-12&checkOutDate=2027-03-15&items[0][adults]=2&items[0][children]=0&items[0][infants]=0';
    const BALI_DREAM_POLICIES_URL = 'https://book-directonline.com/properties/thebalidreamvillaresortcanggu/policies';
    const EASTIN_URL = 'https://reservations.travelclick.com/103521?HotelId=103521&languageid=1&DateIn=03/12/2027&DateOut=03/15/2027&Adults=2&Children=0&Rooms=1&currency=IDR';
    const SYN = 'https://example.test/synthetic';
    const PUBLIC_ENGINE = 'Shown on the public direct booking engine without sign-in; no member-only notice';

    type ObsInput = {
      unitId: string; label: string; total: string; source: string; ratePlan: string;
      scope?: 'exact_unit_stay' | 'unit_stay_guest_count';
      subtotal?: string | null; tax?: string | null; guests?: number | null;
      fees?: 'complete' | 'incomplete' | 'unknown' | 'conflict'; feeStatements?: object[];
      access?: 'public' | 'members_only' | 'unknown'; accessStatement?: string | null; accessSource?: string | null;
      restriction?: 'verified' | 'unverified' | 'conflict'; restrictionStatement?: string | null; restrictionSource?: string | null;
      minStay?: number | null; bookingStart?: string | null; bookingEnd?: string | null; bookingTz?: string | null;
      travelStart?: string | null; travelEnd?: string | null; expiresAt?: string | null;
      bundled?: string[]; isPackage?: boolean;
    };
    const insertObs = async (o: ObsInput) => {
      const guestCountOnly = o.scope === 'unit_stay_guest_count';
      const [row] = await db<{ id: string }[]>`
        insert into pricing.rate_observations (
          accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
          tax_inclusion, is_comparable, noncomparable_reason, source_url, observation_scope, rate_plan_name,
          check_in, check_out, adults, children, displayed_guest_count, observed_at,
          displayed_subtotal, tax_and_service_amount, displayed_total, mandatory_fee_completeness, fee_statements,
          rate_access, rate_access_statement, rate_access_source_url,
          rate_restriction_status, rate_restriction_statement, rate_restriction_source_url,
          min_stay_nights, booking_window_start, booking_window_end, booking_window_timezone,
          travel_window_start, travel_window_end, offer_expires_at, bundled_services, is_package
        ) values (
          ${o.unitId}::uuid, '2026-12-18', '2026-12-01', '2a', 'per_stay', ${o.total}, 'IDR',
          'inclusive', false, 'research_public_observation', ${o.source}, ${o.scope ?? 'exact_unit_stay'}, ${o.ratePlan},
          '2027-03-12', '2027-03-15', ${guestCountOnly ? null : 2}, ${guestCountOnly ? null : 0}, ${o.guests ?? null},
          '2026-12-18T11:40:00Z'::timestamptz,
          ${o.subtotal ?? null}, ${o.tax ?? null}, ${o.total}, ${o.fees ?? 'unknown'},
          ${JSON.stringify(o.feeStatements ?? [])}::text::jsonb,
          ${o.access ?? 'unknown'}, ${o.accessStatement ?? null}, ${o.accessSource ?? null},
          ${o.restriction ?? 'unverified'}, ${o.restrictionStatement ?? null}, ${o.restrictionSource ?? null},
          ${o.minStay ?? null}, ${o.bookingStart ?? null}::date, ${o.bookingEnd ?? null}::date, ${o.bookingTz ?? null},
          ${o.travelStart ?? null}::date, ${o.travelEnd ?? null}::date, ${o.expiresAt ?? null}::timestamptz,
          ${JSON.stringify(o.bundled ?? [])}::text::jsonb, ${o.isPackage ?? false}
        ) returning id::text
      `;
      return row!.id;
    };

    const cangguIds: Record<string, string> = {
      ametisFlexible: await insertObs({
        unitId: cu.ametis, label: 'ametisFlexible', ratePlan: 'FLEXIBLE', source: AMETIS_URL,
        subtotal: '18344211', tax: '4054071', total: '22398282',
        access: 'members_only', accessStatement: 'The indicated rates below only apply to signed in members', accessSource: AMETIS_URL,
      }),
      ametisExtendedStay: await insertObs({
        unitId: cu.ametis, label: 'ametisExtendedStay', ratePlan: 'EXTENDED STAY OFFER - BED & BREAKFAST', source: AMETIS_URL,
        subtotal: '15461550', tax: '3417003', total: '18878553',
        access: 'members_only', accessStatement: 'The indicated rates below only apply to signed in members', accessSource: AMETIS_URL,
        restrictionStatement: "Min. 3 Nights; Luxury Benefits excluded. No booking window shown; another offer on the page says 'Reserve by 10 December 2026' and was still bookable.",
        restrictionSource: AMETIS_URL, minStay: 3, bundled: ['breakfast'],
      }),
      theannaAine: await insertObs({
        unitId: cu.theanna, label: 'theannaAine', ratePlan: 'Room Only', source: THEANNA_URL, total: '5436936',
        scope: 'unit_stay_guest_count', guests: 2,
        access: 'public', accessStatement: PUBLIC_ENGINE, accessSource: THEANNA_URL,
      }),
      baliDream: await insertObs({
        unitId: cu.baliDream, label: 'baliDream', ratePlan: 'Room Only', source: BALI_DREAM_URL, total: '3996000',
        scope: 'unit_stay_guest_count', guests: 2, fees: 'conflict',
        feeStatements: [
          { statement: "Booking summary: 'Includes taxes + fees'", sourceUrl: BALI_DREAM_URL },
          { statement: "Policies: rates 'subject to an additional 21% service charge and tax'", sourceUrl: BALI_DREAM_POLICIES_URL },
        ],
        access: 'public', accessStatement: PUBLIC_ENGINE, accessSource: BALI_DREAM_URL,
      }),
      eastinKickOff: await insertObs({
        unitId: cu.eastin, label: 'eastinKickOff', ratePlan: 'Kick Off 2027 Room Only', source: EASTIN_URL,
        subtotal: '2580000', tax: '541800', total: '3121800',
        access: 'public', accessStatement: PUBLIC_ENGINE, accessSource: EASTIN_URL,
        restriction: 'conflict', restrictionStatement: "'a minimum of 50% Discount on the rate for a stay in the current month', offered for a 12-15 March 2027 stay",
        restrictionSource: EASTIN_URL,
      }),
    };

    // Synthetic only: one eligible public room-only stay, then the same row with exactly one blocker each.
    const eligibleBase: ObsInput = {
      unitId: cu.synthetic, label: 'eligible', ratePlan: 'Synthetic Room Only', source: SYN, total: '4000000', fees: 'complete',
      access: 'public', accessStatement: 'Synthetic public rate', accessSource: SYN,
      restriction: 'verified', restrictionStatement: 'Synthetic: no restrictions shown', restrictionSource: SYN,
    };
    const singleBlockers: Array<[Partial<ObsInput>, string[]]> = [
      [{ access: 'members_only', accessStatement: 'Members only', accessSource: SYN }, ['rate_access_members_only']],
      [{ access: 'unknown', accessStatement: null, accessSource: null }, ['rate_access_unknown']],
      [{ scope: 'unit_stay_guest_count', guests: 2 }, ['party_breakdown_unknown']],
      [{ fees: 'conflict', feeStatements: [{ statement: 'Includes taxes', sourceUrl: SYN }, { statement: 'Taxes extra', sourceUrl: `${SYN}/policies` }] }, ['mandatory_fees_conflict']],
      [{ restriction: 'unverified', restrictionStatement: null, restrictionSource: null }, ['rate_restrictions_unverified']],
      [{ restriction: 'conflict' }, ['rate_restrictions_conflict']],
      [{ isPackage: true, bundled: ['spa', 'dinner'] }, ['package_not_room_only']],
      [{ minStay: 4 }, ['minimum_stay_not_met']],
      [{ travelStart: '2027-03-01', travelEnd: '2027-03-14' }, ['travel_window_not_met']],
      [{ bookingStart: '2020-01-01', bookingEnd: '2020-02-01', bookingTz: 'Asia/Makassar' }, ['booking_window_not_met']],
      [{ bookingStart: '2020-01-01', bookingEnd: '2099-01-01' }, ['booking_window_timezone_unverified']],
      [{ expiresAt: '2020-01-01T00:00:00Z' }, ['offer_expired']],
    ];
    const eligibleId = await insertObs(eligibleBase);
    const singleBlockerIds: Array<[string, string[]]> = [];
    for (const [overrides, exclusions] of singleBlockers) {
      singleBlockerIds.push([await insertObs({ ...eligibleBase, total: '1000000', ...overrides }), exclusions]);
    }
    // Synthetic only: booking window that closes at Bali midnight, evaluated at fixed instants below.
    const baliWindowId = await insertObs({ ...eligibleBase, total: '2000000', bookingEnd: '2026-12-11', bookingTz: 'Asia/Makassar' });

    // --- Database boundary ---------------------------------------------------------
    const exactBase = {
      unit: unit.meru, total: '3357.75', comparable: false, reason: 'research_public_observation' as string | null,
      checkIn: '2027-03-12' as string | null, adults: 2 as number | null, observedAt: OBSERVED_AT as string | null,
      source: RMS_SOURCE_URL as string | null, displayed: '3357.75' as string | null, priceUnit: 'per_stay',
    };
    const tryExact = (overrides: Partial<typeof exactBase>) => {
      const o = { ...exactBase, ...overrides };
      return db`
        insert into pricing.rate_observations (
          accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
          is_comparable, noncomparable_reason, source_url, observation_scope,
          check_in, check_out, adults, children, observed_at, displayed_total
        ) values (
          ${o.unit}::uuid, '2026-12-18', '2026-12-01', '2a', ${o.priceUnit}::pricing.price_unit, ${o.total}, 'USD',
          ${o.comparable}, ${o.reason}, ${o.source}, 'exact_unit_stay',
          ${o.checkIn}::date, ${o.checkIn ? '2027-03-15' : null}::date, ${o.adults}, ${o.adults == null ? null : 0},
          ${o.observedAt}::timestamptz, ${o.displayed}
        )
      `;
    };
    await assert.rejects(tryExact({ comparable: true, reason: null }), rejectsWithConstraint('rate_observations_public_never_comparable'));
    await assert.rejects(tryExact({ checkIn: null }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ adults: null }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ observedAt: null }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ source: null }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ displayed: null }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ priceUnit: 'per_night' }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(tryExact({ total: '1.00' }), rejectsWithConstraint('rate_observations_exact_stay_complete'));
    await assert.rejects(
      db`
        insert into pricing.rate_observations (accommodation_unit_id, observed_on, year_month, occupancy_code, amount, currency, observation_scope)
        values (${unit.meru}::uuid, '2027-03-12', '2027-03-01', '2a', 1119.25, 'USD', 'monthly_median')
      `,
      rejectsWithConstraint('rate_observations_public_never_comparable'),
    );

    // Eligibility evidence boundaries.
    const tryObs = (o: Partial<ObsInput>) => insertObs({ ...eligibleBase, ...o });
    await assert.rejects(tryObs({ accessStatement: null }), rejectsWithConstraint('rate_observations_rate_access_evidence'));
    await assert.rejects(
      tryObs({ access: 'members_only', accessStatement: 'Members only', accessSource: null }),
      rejectsWithConstraint('rate_observations_rate_access_evidence'),
    );
    await assert.rejects(tryObs({ access: 'guests' as 'public' }), rejectsWithConstraint('rate_observations_rate_access_known'));
    // "Guests 2" cannot be stored as two adults and zero children, and a guest count needs its own scope.
    await assert.rejects(
      db`
        insert into pricing.rate_observations (
          accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
          is_comparable, noncomparable_reason, source_url, observation_scope,
          check_in, check_out, adults, children, displayed_guest_count, observed_at, displayed_total
        ) values (
          ${cu.theanna}::uuid, '2026-12-18', '2026-12-01', '2a', 'per_stay', 5436936, 'IDR',
          false, 'research_public_observation', ${THEANNA_URL}, 'unit_stay_guest_count',
          '2027-03-12', '2027-03-15', 2, 0, 2, now(), 5436936
        )
      `,
      rejectsWithConstraint('rate_observations_guest_count_stay_complete'),
    );
    await assert.rejects(tryObs({ scope: 'unit_stay_guest_count', guests: null }), rejectsWithConstraint('rate_observations_guest_count_stay_complete'));
    await assert.rejects(
      db`
        insert into pricing.rate_observations (
          accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency,
          is_comparable, noncomparable_reason, source_url, observation_scope,
          check_in, check_out, adults, children, displayed_guest_count, observed_at, displayed_total
        ) values (
          ${cu.theanna}::uuid, '2026-12-18', '2026-12-01', '2a', 'per_stay', 5436936, 'IDR',
          false, 'research_public_observation', ${THEANNA_URL}, 'exact_unit_stay',
          '2027-03-12', '2027-03-15', null, null, 2, now(), 5436936
        )
      `,
      rejectsWithConstraint('rate_observations_exact_stay_complete'),
    );
    await assert.rejects(tryObs({ guests: 3 }), rejectsWithConstraint('rate_observations_guest_count_valid'));
    await assert.rejects(
      tryObs({ fees: 'conflict', feeStatements: [{ statement: 'Includes taxes', sourceUrl: SYN }] }),
      rejectsWithConstraint('rate_observations_fee_conflict_evidence'),
    );
    await assert.rejects(
      tryObs({ fees: 'conflict', feeStatements: [{ statement: 'Includes taxes', sourceUrl: SYN }, { statement: 'Taxes extra' }] }),
      rejectsWithConstraint('rate_observations_fee_statements_shape'),
    );
    await assert.rejects(tryObs({ restrictionSource: null }), rejectsWithConstraint('rate_observations_restriction_evidence'));
    // Blank or whitespace-only evidence is rejected, whichever evidence check fires first.
    const blankEvidence = rejectsWithOneOf([
      'rate_observations_evidence_text_not_blank',
      'rate_observations_rate_access_evidence',
      'rate_observations_restriction_evidence',
    ]);
    for (const blank of ['', '   ', '\t\n']) {
      await assert.rejects(tryObs({ accessStatement: blank }), blankEvidence);
      await assert.rejects(tryObs({ accessSource: blank }), blankEvidence);
      await assert.rejects(tryObs({ restrictionStatement: blank }), blankEvidence);
      await assert.rejects(tryObs({ restrictionSource: blank }), blankEvidence);
      await assert.rejects(
        tryObs({ access: 'unknown', accessStatement: blank, accessSource: null }),
        rejectsWithConstraint('rate_observations_evidence_text_not_blank'),
      );
      await assert.rejects(
        tryObs({ fees: 'conflict', feeStatements: [{ statement: 'Includes taxes', sourceUrl: SYN }, { statement: blank, sourceUrl: SYN }] }),
        rejectsWithConstraint('rate_observations_fee_statements_shape'),
      );
      await assert.rejects(
        tryObs({ fees: 'conflict', feeStatements: [{ statement: 'Includes taxes', sourceUrl: SYN }, { statement: 'Taxes extra', sourceUrl: blank }] }),
        rejectsWithConstraint('rate_observations_fee_statements_shape'),
      );
      await assert.rejects(
        tryObs({ bookingEnd: '2027-01-01', bookingTz: blank }),
        rejectsWithConstraint('rate_observations_booking_window_timezone_valid'),
      );
    }
    await assert.rejects(
      tryObs({ bookingEnd: '2027-01-01', bookingTz: 'Bali/Canggu' }),
      rejectsWithConstraint('rate_observations_booking_window_timezone_valid'),
    );
    await assert.rejects(tryObs({ minStay: 0 }), rejectsWithConstraint('rate_observations_restriction_values_valid'));
    await assert.rejects(
      tryObs({ travelStart: '2027-03-15', travelEnd: '2027-03-12' }),
      rejectsWithConstraint('rate_observations_restriction_values_valid'),
    );
    await assert.rejects(tryObs({ bundled: [3 as unknown as string] }), rejectsWithConstraint('rate_observations_restriction_values_valid'));
    const [newColumnDefaults] = await db<{ access: string; restriction: string; fees: string; pkg: boolean }[]>`
      insert into pricing.rate_observations (accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency, is_comparable)
      values (${unit.legacy}::uuid, '2027-04-05', '2027-04-01', '2a', 'per_night', 650, 'USD', true)
      returning rate_access as access, rate_restriction_status as restriction, mandatory_fee_completeness as fees, is_package as pkg
    `;
    assert.deepEqual(newColumnDefaults, { access: 'unknown', restriction: 'unverified', fees: 'unknown', pkg: false });

    // Legacy rows keep their default scope and still feed monthly profiles.
    const legacyRows = await db<{ scope: string }[]>`
      insert into pricing.rate_observations (accommodation_unit_id, observed_on, year_month, occupancy_code, price_unit, amount, currency, is_comparable)
      values
        (${unit.legacy}::uuid, '2027-03-05', '2027-03-01', '2a', 'per_night', 500, 'USD', true),
        (${unit.legacy}::uuid, '2027-03-20', '2027-03-01', '2a', 'per_night', 700, 'USD', true)
      returning observation_scope as scope
    `;
    assert.deepEqual(legacyRows.map((r) => r.scope), ['legacy', 'legacy']);
    const [legacyProfile] = await db<{ sample_count: number; amount_mean: string }[]>`
      select sample_count, amount_mean::text from pricing.derive_sampled_monthly_profile(
        ${unit.legacy}::uuid, '2027-03-01'::date, '2a', 'USD', 'per_night'::pricing.price_unit
      )
    `;
    assert.equal(legacyProfile!.sample_count, 2);
    assert.equal(Number(legacyProfile!.amount_mean), 600);

    // Public observations cannot produce a monthly profile in either the observed or the stay month.
    const cangguUnits = Object.values(cu);
    for (const unitId of [unit.meru, unit.nila, unit.manis, unit.synthetic]) {
      for (const [month, priceUnit] of [['2026-12-01', 'per_stay'], ['2027-03-01', 'per_stay'], ['2027-03-01', 'per_night']] as const) {
        await assert.rejects(
          db`select * from pricing.derive_sampled_monthly_profile(${unitId}::uuid, ${month}::date, '2a', 'USD', ${priceUnit}::pricing.price_unit)`,
          (error: unknown) => (error as { code?: string }).code === 'P0002',
        );
      }
    }
    for (const unitId of cangguUnits) {
      for (const [month, priceUnit] of [['2026-12-01', 'per_stay'], ['2027-03-01', 'per_stay'], ['2027-03-01', 'per_night']] as const) {
        await assert.rejects(
          db`select * from pricing.derive_sampled_monthly_profile(${unitId}::uuid, ${month}::date, '2a', 'IDR', ${priceUnit}::pricing.price_unit)`,
          (error: unknown) => (error as { code?: string }).code === 'P0002',
        );
      }
    }
    const [profiles] = await db<{ n: number }[]>`
      select count(*)::int as n from pricing.monthly_accommodation_profiles
      where accommodation_unit_id = any(${[unit.meru, unit.nila, unit.manis, unit.synthetic, ...cangguUnits]}::uuid[])
    `;
    assert.equal(profiles!.n, 0);
    // No supplier-confirmed or other offer rate exists for any observed unit.
    const [offerRates] = await db<{ n: number }[]>`
      select count(*)::int as n from pricing.offer_rate_versions v
      join pricing.offers o on o.id = v.offer_id
      where o.subject_kind = 'accommodation_unit'
        and o.accommodation_unit_id = any(${[unit.meru, unit.nila, unit.manis, unit.synthetic, ...cangguUnits]}::uuid[])
    `;
    assert.equal(offerRates!.n, 0);

    // --- Application ---------------------------------------------------------------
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
    const { EstimateService } = await import('../src/modules/pricing/application/estimate.service.ts');
    const { PublicRateObservationPreviewService } = await import(
      '../src/modules/pricing/application/public-rate-observation-preview.service.ts'
    );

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

    const route = '/v1/admin/planner/stay-comparison/public-observations';
    const request = { placeId, checkIn: '2027-03-12', checkOut: '2027-03-15', adults: 2, children: 0 };

    // Same authorization and feature gate as the staff stay comparison.
    assert.equal((await httpJson(baseUrl, route, null, request)).status, 401);
    assert.equal((await httpJson(baseUrl, route, customer, request)).status, 403);
    assert.equal((await httpJson(baseUrl, route, operator, { ...request, checkOut: '2027-03-12' })).status, 400);
    env.PLANNER_STAY_COMPARISON_ENABLED = 'false';
    assert.equal((await httpJson(baseUrl, route, operator, request)).status, 404);
    env.PLANNER_STAY_COMPARISON_ENABLED = 'true';

    const preview = await httpJson(baseUrl, route, operator, request);
    assert.equal(preview.status, 200, JSON.stringify(preview.json));
    assert.equal(preview.json.priceSource, 'public_rate_observations');
    assert.equal(preview.json.researchOnly, true);
    const items = new Map<string, Json>((preview.json.items as Json[]).map((item) => [item.observationId, item]));
    assert.equal(items.size, 4, 'legacy rows are not shown as stay evidence');

    const expected = [
      [meruObs!.id, 'Cliff Front 1 - Meru', '2775.00', '582.75', '3357.75'],
      [nilaObs!.id, 'Ocean View 5 - Nila', '2250.00', '472.50', '2722.50'],
      [manisObs!.id, 'Jungle View 27 - Manis', '1875.00', '393.75', '2268.75'],
    ] as const;
    for (const [id, name, subtotal, tax, total] of expected) {
      const item = items.get(id)!;
      assert.ok(item, `${name} appears in the staff preview`);
      assert.equal(item.unitName, name);
      assert.equal(item.ratePlanName, 'Villa Only');
      assert.equal(item.currency, 'USD');
      assert.equal(item.displayedSubtotal, subtotal);
      assert.equal(item.taxAndServiceAmount, tax);
      assert.equal(item.displayedTotal, total);
      assert.equal(item.availabilityShown, 'Only 1 left');
      assert.equal(item.observedAt, OBSERVED_AT);
      assert.equal(item.sourceUrl, RMS_SOURCE_URL);
      assert.equal(item.resolvedSourceUrl, RMS_RESOLVED_URL);
      assert.equal(item.mandatoryFeeCompleteness, 'unknown');
      assert.equal(item.priceKind, 'public_observation');
      assert.equal(item.supplierConfirmed, false);
      assert.equal(item.bookableAvailability, false);
      assert.equal(item.packageTotalEligible, false);
      assert.equal(item.eligibleForAllInRanking, false);
      assert.deepEqual(item.rankingExclusions, ['mandatory_fees_unknown', 'rate_access_unknown', 'rate_restrictions_unverified']);
      assert.equal(item.terms.ratePlanCancellation.status, 'confirmed');
      assert.equal(item.terms.ratePlanCancellation.ratePlanName, 'Villa Only');
      assert.equal(item.terms.propertyGeneralTerms.status, 'conflict');
      assert.equal(item.terms.propertyGeneralTerms.sourceUrl, USV_TERMS_URL);
      for (const key of ['depositSchedule', 'balanceTiming', 'amendment', 'noShow']) {
        assert.equal(item.terms[key].status, 'pending', key);
      }
      assert.equal(item.optionalExtras[0].includedInDisplayedTotal, false);
    }

    const synthetic = items.get(syntheticObs!.id)!;
    assert.equal(synthetic.eligibleForAllInRanking, true);
    assert.equal(synthetic.supplierConfirmed, false);
    assert.equal(synthetic.packageTotalEligible, false);
    assert.deepEqual(preview.json.rankedObservationIds, [syntheticObs!.id]);
    assert.equal(preview.json.cheapestObservationId, syntheticObs!.id);

    // A different party or different dates leave nothing rankable.
    const otherParty = await httpJson(baseUrl, route, operator, { ...request, adults: 4 });
    assert.equal(otherParty.status, 200);
    assert.deepEqual(otherParty.json.rankedObservationIds, []);
    const otherDates = await httpJson(baseUrl, route, operator, { ...request, checkIn: '2027-03-20', checkOut: '2027-03-23' });
    assert.equal(otherDates.status, 200);
    assert.deepEqual(otherDates.json.rankedObservationIds, []);
    assert.ok((otherDates.json.items as Json[]).every((item) => item.rankingExclusions.includes('mismatched_dates')));

    // Canggu: every fixture stays visible with its displayed amount and source; only the synthetic eligible row ranks.
    const canggu = await httpJson(baseUrl, route, operator, { ...request, placeId: cangguPlaceId });
    assert.equal(canggu.status, 200, JSON.stringify(canggu.json));
    const cItems = new Map<string, Json>((canggu.json.items as Json[]).map((item) => [item.observationId, item]));
    assert.equal(cItems.size, 5 + 1 + singleBlockers.length + 1);
    assert.deepEqual(cItems.get(baliWindowId)!.rankingExclusions, ['booking_window_not_met']);

    // Stored Bali booking window, evaluated through the preview service at fixed instants.
    const previewService = nestApp.get(PublicRateObservationPreviewService);
    const baliAt = async (instant: string) => {
      const result = await previewService.preview({ ...request, placeId: cangguPlaceId }, instant);
      return result.items.find((item) => item.observationId === baliWindowId)!;
    };
    const beforeBaliMidnight = await baliAt('2026-12-10T15:59:59Z');
    assert.deepEqual(beforeBaliMidnight.rankingExclusions, []);
    assert.equal(beforeBaliMidnight.rateRestrictions.bookingWindowTimezone, 'Asia/Makassar');
    assert.deepEqual(beforeBaliMidnight.rateRestrictions.bookingWindow, { start: null, end: '2026-12-11' });
    assert.deepEqual((await baliAt('2026-12-10T16:00:00Z')).rankingExclusions, ['booking_window_not_met']);
    assert.deepEqual((await baliAt('2026-12-10T16:30:00Z')).rankingExclusions, ['booking_window_not_met']);
    assert.deepEqual(canggu.json.rankedObservationIds, [eligibleId]);
    assert.equal(canggu.json.cheapestObservationId, eligibleId);
    assert.equal(typeof canggu.json.evaluatedAt, 'string');

    const sortedCodes = (values: string[]) => [...values].sort();
    const cangguExpected: Array<[string, string, string, string[]]> = [
      ['ametisFlexible', '22398282.00', AMETIS_URL, ['rate_access_members_only', 'mandatory_fees_unknown', 'rate_restrictions_unverified']],
      ['ametisExtendedStay', '18878553.00', AMETIS_URL, ['rate_access_members_only', 'mandatory_fees_unknown', 'rate_restrictions_unverified']],
      ['theannaAine', '5436936.00', THEANNA_URL, ['party_breakdown_unknown', 'mandatory_fees_unknown', 'rate_restrictions_unverified']],
      ['baliDream', '3996000.00', BALI_DREAM_URL, ['party_breakdown_unknown', 'mandatory_fees_conflict', 'rate_restrictions_unverified']],
      ['eastinKickOff', '3121800.00', EASTIN_URL, ['mandatory_fees_unknown', 'rate_restrictions_conflict']],
    ];
    for (const [key, total, source, exclusions] of cangguExpected) {
      const item = cItems.get(cangguIds[key]!)!;
      assert.ok(item, key);
      assert.equal(item.displayedTotal, total, key);
      assert.equal(item.sourceUrl, source, key);
      assert.equal(item.currency, 'IDR', key);
      assert.equal(item.visibleInStaffPreview, true, key);
      assert.equal(item.eligibleForAllInRanking, false, key);
      assert.deepEqual(sortedCodes(item.rankingExclusions), sortedCodes(exclusions), key);
      assert.equal(item.priceKind, 'public_observation', key);
      assert.equal(item.supplierConfirmed, false, key);
      assert.equal(item.bookableAvailability, false, key);
      assert.equal(item.packageTotalEligible, false, key);
    }
    const ametisItem = cItems.get(cangguIds.ametisFlexible!)!;
    assert.deepEqual(ametisItem.rateAccess, {
      access: 'members_only', statement: 'The indicated rates below only apply to signed in members', sourceUrl: AMETIS_URL,
    });
    assert.equal(ametisItem.displayedSubtotal, '18344211.00');
    assert.equal(ametisItem.taxAndServiceAmount, '4054071.00');
    for (const key of ['theannaAine', 'baliDream']) {
      const item = cItems.get(cangguIds[key]!)!;
      assert.equal(item.observationScope, 'unit_stay_guest_count', key);
      assert.equal(item.displayedGuestCount, 2, key);
      assert.equal(item.adults, null, key);
      assert.equal(item.children, null, key);
    }
    const baliItem = cItems.get(cangguIds.baliDream!)!;
    assert.equal(baliItem.mandatoryFeeCompleteness, 'conflict');
    assert.deepEqual(baliItem.feeStatements, [
      { statement: "Booking summary: 'Includes taxes + fees'", sourceUrl: BALI_DREAM_URL },
      { statement: "Policies: rates 'subject to an additional 21% service charge and tax'", sourceUrl: BALI_DREAM_POLICIES_URL },
    ]);
    const eastinItem = cItems.get(cangguIds.eastinKickOff!)!;
    assert.equal(eastinItem.rateRestrictions.status, 'conflict');
    assert.match(eastinItem.rateRestrictions.statement, /current month/);
    const extendedItem = cItems.get(cangguIds.ametisExtendedStay!)!;
    assert.equal(extendedItem.rateRestrictions.minStayNights, 3);
    assert.deepEqual(extendedItem.rateRestrictions.bundledServices, ['breakfast']);
    const extendedTwoNights = await httpJson(baseUrl, route, operator, { ...request, placeId: cangguPlaceId, checkOut: '2027-03-14' });
    assert.ok(
      (extendedTwoNights.json.items as Json[])
        .find((item) => item.observationId === cangguIds.ametisExtendedStay)!
        .rankingExclusions.includes('minimum_stay_not_met'),
    );

    for (const [id, exclusions] of singleBlockerIds) {
      const item = cItems.get(id)!;
      assert.deepEqual(item.rankingExclusions, exclusions, JSON.stringify(item));
      assert.equal(item.displayedTotal, '1000000.00');
      assert.equal(item.visibleInStaffPreview, true);
    }
    const packageItem = (canggu.json.items as Json[]).find((item) => item.rateRestrictions.isPackage)!;
    assert.deepEqual(packageItem.rateRestrictions.bundledServices, ['spa', 'dinner']);
    assert.equal(packageItem.packageTotalEligible, false);

    // Stay comparison: no exact-unit offer exists, so no observation is priced or ranked there.
    const stay = await httpJson(baseUrl, '/v1/admin/planner/stay-comparison', operator, {
      destination: 'phuket', checkIn: '2027-03-12', checkOut: '2027-03-15', adults: 2, placeId,
    });
    assert.equal(stay.status, 200, JSON.stringify(stay.json));
    assert.deepEqual(stay.json.options, []);
    assert.deepEqual(stay.json.ranked, []);
    for (const id of [unit.meru, unit.nila, unit.manis, unit.synthetic]) {
      assert.ok(
        (stay.json.excluded as Json[]).some((e) => e.unitId === id && e.reason === 'no_exact_unit_offer'),
        JSON.stringify(stay.json.excluded),
      );
    }
    const cangguStay = await httpJson(baseUrl, '/v1/admin/planner/stay-comparison', operator, {
      destination: 'phuket', checkIn: '2027-03-12', checkOut: '2027-03-15', adults: 2, placeId: cangguPlaceId,
    });
    assert.equal(cangguStay.status, 200, JSON.stringify(cangguStay.json));
    assert.deepEqual(cangguStay.json.options, []);
    assert.deepEqual(cangguStay.json.ranked, []);
    for (const id of cangguUnits) {
      assert.ok(
        (cangguStay.json.excluded as Json[]).some((e) => e.unitId === id && e.reason === 'no_exact_unit_offer'),
        JSON.stringify(cangguStay.json.excluded),
      );
    }

    // Estimate isolation: with only public observations stored, every night is unpriced.
    // Any thrown error fails the test.
    const estimates = nestApp.get(EstimateService);
    const nights = ['2027-03-12', '2027-03-13', '2027-03-14'];
    for (const unitId of [unit.meru, unit.nila, unit.manis, unit.synthetic]) {
      const estimate = await estimates.calculate({
        party: { adults: 2, children: 0 },
        stay: { checkIn: '2027-03-12', checkOut: '2027-03-15', placeId, accommodationUnitId: unitId, occupancyCode: '2a', currency: 'USD' },
        asOfDate: '2026-12-18',
        displayCurrency: 'USD',
      });
      assert.equal(estimate.completeness.isComplete, false);
      assert.deepEqual(
        estimate.completeness.missing.map((m) => [m.code, m.field]),
        nights.map((night) => ['missing_month_rate', `stay.night.${night}`]),
      );
      assert.deepEqual(
        estimate.lineItems.map((line) => [line.kind, line.totalMinor]),
        nights.map(() => ['accommodation_night', null]),
      );
      assert.equal(estimate.totals.groupSubtotalMinor, null);
      assert.equal(estimate.totals.groupTotalMinor, null);
    }
    for (const unitId of cangguUnits) {
      const estimate = await estimates.calculate({
        party: { adults: 2, children: 0 },
        stay: { checkIn: '2027-03-12', checkOut: '2027-03-15', placeId: cangguPlaceId, accommodationUnitId: unitId, occupancyCode: '2a', currency: 'IDR' },
        asOfDate: '2026-12-18',
        displayCurrency: 'IDR',
      });
      assert.equal(estimate.completeness.isComplete, false);
      assert.deepEqual(
        estimate.completeness.missing.map((m) => [m.code, m.field]),
        nights.map((night) => ['missing_month_rate', `stay.night.${night}`]),
      );
      assert.equal(estimate.totals.groupTotalMinor, null);
    }
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    const cleanupErrors: unknown[] = [];
    await app?.close().catch((error) => cleanupErrors.push(error));
    await nestClient?.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    await fixture?.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    await admin.unsafe(`drop database if exists "${disposableDb}" with (force)`).catch((error) => cleanupErrors.push(error));
    await admin.end({ timeout: 1 }).catch((error) => cleanupErrors.push(error));
    if (!primaryError && cleanupErrors.length > 0) throw cleanupErrors[0];
  }
});
