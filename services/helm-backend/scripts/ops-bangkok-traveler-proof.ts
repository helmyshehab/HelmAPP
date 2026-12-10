/**
 * Traveler proof against local DATABASE_URL for Bangkok curated loop:
 * curated demo resolve + personalize with mock AI (deterministic fallback).
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { BANGKOK_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/bangkok-area-drive-minutes.v1.ts';

const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const MOCK_STAY_EXTERNAL_KEY = 'manual:bangkok:traveler-proof-stay';
const MOCK_SUPPLIER_CODE = 'bangkok-traveler-proof';

async function ensureMockStayInventory(databaseUrl: string): Promise<void> {
  const sql = postgres(databaseUrl, { max: 1, onnotice() {} });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('catalog.content_write_helper', '1', true)`;

      const publishedStay = await tx`
        select p.id
        from catalog.places p
        join catalog.destinations d on d.id = p.destination_id
        join catalog.accommodation_units u on u.place_id = p.id
        join pricing.offers o on o.accommodation_unit_id = u.id and o.is_active = true
        where d.slug = 'bangkok'
          and p.category = 'accommodation'
          and p.lifecycle_status = 'published'
          and p.external_key = 'manual:bangkok:sukhumvit-planner-stay'
        limit 1
      `;
      if (publishedStay[0]?.id) {
        console.log('mock stay inventory: using published sukhumvit-planner-stay');
        return;
      }

      const dest = await tx`
        select d.id as destination_id, c.id as city_id, a.id as area_id
        from catalog.destinations d
        join geo.cities c on c.country_code = d.country_code and c.slug = 'bangkok'
        left join geo.areas a on a.city_id = c.id and a.slug = 'sukhumvit'
        where d.slug = 'bangkok'
        limit 1
      `;
      if (!dest[0]?.destination_id || !dest[0]?.city_id || !dest[0]?.area_id) {
        throw new Error('bangkok destination/city/sukhumvit area missing — run publish scripts first');
      }

      const existing = await tx`
        select id from catalog.places where external_key = ${MOCK_STAY_EXTERNAL_KEY} limit 1
      `;
      let placeId = existing[0]?.id as string | undefined;
      if (!placeId) {
        const inserted = await tx`
          insert into catalog.places (
            destination_id, city_id, area_id, category, slug, name_en, name_ar,
            external_key, latitude, longitude, lifecycle_status, is_featured
          ) values (
            ${dest[0].destination_id}::uuid,
            ${dest[0].city_id}::uuid,
            ${dest[0].area_id}::uuid,
            'accommodation',
            'traveler-proof-sukhumvit-stay',
            'Traveler Proof Sukhumvit Stay',
            'إقامة إثبات المسافر سوخومفيت',
            ${MOCK_STAY_EXTERNAL_KEY},
            13.73726,
            100.56035,
            'draft',
            true
          )
          returning id
        `;
        placeId = inserted[0]!.id as string;
        await tx`
          insert into catalog.place_accommodation_details (
            place_id, accommodation_type, amenities, check_in_time, check_out_time
          ) values (
            ${placeId}::uuid,
            'hotel',
            ${tx.json(['accessibility:wheelchair', 'safety:verified', 'min_age:0'])},
            '15:00',
            '11:00'
          )
          on conflict (place_id) do nothing
        `;
        for (const status of ['pending_verification', 'verified', 'approved', 'published'] as const) {
          await tx`
            update catalog.places
            set lifecycle_status = ${status}::catalog.lifecycle_status,
                published_at = case when ${status} = 'published' then now() else published_at end
            where id = ${placeId}::uuid
          `;
        }
      }

      const units = await tx`
        select id from catalog.accommodation_units
        where place_id = ${placeId}::uuid and slug = 'deluxe'
        limit 1
      `;
      let unitId = units[0]?.id as string | undefined;
      if (!unitId) {
        const insertedUnit = await tx`
          insert into catalog.accommodation_units (
            place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
          ) values (
            ${placeId}::uuid, 'deluxe', 'Deluxe', 'ديلوكس', 'room', 3, 2, 1
          )
          returning id
        `;
        unitId = insertedUnit[0]!.id as string;
      }

      await tx`
        insert into pricing.currencies (code, name_en, name_ar, minor_units)
        values ('THB', 'Thai Baht', 'بات', 2), ('EGP', 'Egyptian Pound', 'جنيه', 2)
        on conflict (code) do nothing
      `;
      await tx`
        insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
        values ('THB', 'EGP', 1.5, '2026-01-01', 'traveler_proof')
        on conflict do nothing
      `;

      const suppliers = await tx`
        select id from pricing.suppliers where code = ${MOCK_SUPPLIER_CODE} limit 1
      `;
      let supplierId = suppliers[0]?.id as string | undefined;
      if (!supplierId) {
        const insertedSupplier = await tx`
          insert into pricing.suppliers (code, name_en)
          values (${MOCK_SUPPLIER_CODE}, 'Bangkok Traveler Proof')
          returning id
        `;
        supplierId = insertedSupplier[0]!.id as string;
      }

      const offers = await tx`
        select id from pricing.offers
        where code = 'traveler-proof-stay-bar' and accommodation_unit_id = ${unitId}::uuid
        limit 1
      `;
      let offerId = offers[0]?.id as string | undefined;
      if (!offerId) {
        const insertedOffer = await tx`
          insert into pricing.offers (
            subject_kind, accommodation_unit_id, supplier_id, code, name_en,
            availability_status, is_active
          ) values (
            'accommodation_unit', ${unitId}::uuid, ${supplierId}::uuid,
            'traveler-proof-stay-bar', 'Traveler Proof Stay', 'available', true
          )
          returning id
        `;
        offerId = insertedOffer[0]!.id as string;
      }

      const rates = await tx`
        select id from pricing.offer_rate_versions where offer_id = ${offerId}::uuid limit 1
      `;
      if (!rates[0]) {
        await tx`
          insert into pricing.offer_rate_versions (
            offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
            amount_kind, amount, currency, tax_inclusion, effective_from, effective_until, verification_status
          ) values
            (${offerId}::uuid, 1, 'base', 'unit', '2a', 'per_night',
             'supplier_provided', 3200, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
            (${offerId}::uuid, 1, 'base', 'unit', '2a1c', 'per_night',
             'supplier_provided', 3200, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
            (${offerId}::uuid, 1, 'cleaning_fee', 'unit', 'any', 'per_stay',
             'supplier_provided', 400, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified')
        `;
      }
    });
    console.log('mock stay inventory: ensured');
  } finally {
    await sql.end({ timeout: 1 });
  }
}

async function httpJson(
  baseUrl: string,
  method: string,
  pathName: string,
  token?: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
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
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { raw: text };
    }
  }
  return { status: res.status, json };
}

function summarizeSchedule(schedule: unknown): {
  meals: number;
  experiences: number;
  freeVisits: number;
  accommodations: number;
  mealLabels: string[];
  experienceLabels: string[];
} {
  const stops = Array.isArray(schedule) ? schedule : [];
  const mealLabels: string[] = [];
  const experienceLabels: string[] = [];
  let meals = 0;
  let experiences = 0;
  let freeVisits = 0;
  let accommodations = 0;
  for (const raw of stops) {
    const stop = raw as Record<string, unknown>;
    const role = String(stop.role ?? '');
    const label = String(stop.labelEn ?? stop.label ?? stop.nameEn ?? stop.titleEn ?? stop.placeSlug ?? stop.slug ?? role);
    if (role === 'meal') {
      meals += 1;
      mealLabels.push(label);
    } else if (role === 'experience') {
      experiences += 1;
      experienceLabels.push(label);
    } else if (role === 'free_visit' || role === 'rest') {
      freeVisits += 1;
    } else if (role === 'accommodation') {
      accommodations += 1;
    }
  }
  return { meals, experiences, freeVisits, accommodations, mealLabels, experienceLabels };
}

async function main() {
  const envPath = 'C:/Users/DELL/Desktop/HelmAPP/.env';
  const envFile = readFileSync(envPath, 'utf8');
  let databaseUrl =
    process.env.DATABASE_URL ??
    envFile.split(/\r?\n/).find((line) => line.startsWith('DATABASE_URL='))?.slice('DATABASE_URL='.length).trim();
  if (!databaseUrl) throw new Error('DATABASE_URL required');
  if (
    (databaseUrl.startsWith('"') && databaseUrl.endsWith('"')) ||
    (databaseUrl.startsWith("'") && databaseUrl.endsWith("'"))
  ) {
    databaseUrl = databaseUrl.slice(1, -1);
  }
  const host = new URL(databaseUrl).hostname;
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error('refusing non-local database');
  }

  const jwtSecret =
    process.env.SUPABASE_JWT_SECRET ??
    envFile.split(/\r?\n/).find((line) => line.startsWith('SUPABASE_JWT_SECRET='))?.slice('SUPABASE_JWT_SECRET='.length).trim() ??
    'test-only-helm-jwt-secret-min-32-chars!!';

  const sql = postgres(databaseUrl, { max: 1, onnotice() {} });
  try {
    await sql`
      insert into identity.user_accounts (id, auth_provider_ref, primary_email, status)
      values (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'traveler-proof@test.local', 'active')
      on conflict (id) do nothing
    `;
  } finally {
    await sql.end({ timeout: 1 });
  }

  await ensureMockStayInventory(databaseUrl);

  process.env.NODE_ENV = 'test';
  process.env.AUTH_PROVIDER = 'mock';
  process.env.SUPABASE_JWT_SECRET = jwtSecret.replace(/^["']|["']$/g, '');
  process.env.DATABASE_URL = databaseUrl;
  process.env.LOG_LEVEL = 'error';
  process.env.API_VERSION = 'v1';
  process.env.AI_PROVIDER = 'mock';
  process.env.PAYMENT_PROVIDER = 'mock';
  process.env.FLIGHT_PROVIDER = 'mock';
  process.env.STORAGE_PROVIDER = 'mock';
  process.env.NOTIFY_PROVIDER = 'console';
  process.env.PLANNER_DETERMINISTIC_ENABLED = 'true';
  process.env.PLANNER_PERSONALIZATION_ENABLED = 'true';
  process.env.PLANNER_AI_KILL_SWITCH = 'true';
  process.env.PLANNER_QUOTA_FULL_GENERATE_PER_DAY = '40';
  process.env.PLANNER_QUOTA_DAY_REGEN_PER_DAY = '40';
  process.env.PLANNER_BANGKOK_TRANSFER_MINUTES_JSON = JSON.stringify(BANGKOK_AREA_DRIVE_MINUTES);

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.ts');
  const { MockAuthAdapter } = await import(
    '../src/infrastructure/adapters/mock/mock-auth.adapter.ts'
  );
  const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');

  const nestApp = await NestFactory.create(AppModule, { logger: false });
  nestApp.setGlobalPrefix('v1');
  await nestApp.listen(0, '127.0.0.1');
  const drizzleClient = nestApp.get(DRIZZLE) as { $client?: { end?: (o?: object) => Promise<void> } };
  const auth = nestApp.get(MockAuthAdapter);
  const customerToken = await auth.issueAccessToken({
    userId: CUSTOMER_ID,
    roles: ['customer'],
  });
  const baseUrl = await nestApp.getUrl();

  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];

  try {
    const listed = await httpJson(baseUrl, 'GET', '/v1/planner/curated-itineraries/bangkok', customerToken);
    checks.push({
      name: 'list curated',
      ok: listed.status === 200 && Array.isArray(listed.json) && (listed.json as unknown[]).length > 0,
      detail: `status=${listed.status} count=${Array.isArray(listed.json) ? (listed.json as unknown[]).length : 'n/a'}`,
    });

    const demo = await httpJson(
      baseUrl,
      'GET',
      '/v1/planner/curated-itineraries/bangkok/bangkok-balanced-first-timer-3d',
      customerToken,
    );
    const demoStops = Array.isArray((demo.json as { stops?: unknown }).stops)
      ? ((demo.json as { stops: Array<Record<string, unknown>> }).stops)
      : [];
    const resolvedCatalog = demoStops.filter((s) => s.catalogResolved === true).length;
    const linked = demoStops.filter((s) => s.catalogLink && s.demoOnly !== true).length;
    checks.push({
      name: 'get curated demo',
      ok: demo.status === 200 && String((demo.json as { slug?: string }).slug ?? '') === 'bangkok-balanced-first-timer-3d',
      detail: `status=${demo.status} linked=${linked} resolved=${resolvedCatalog}`,
    });

    const personalize = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
      destination: 'bangkok',
      dateMode: 'exact',
      checkIn: '2026-08-10',
      checkOut: '2026-08-13',
      adults: 2,
      interests: ['food', 'culture'],
      asOfDate: '2026-08-01',
      clientRequestKey: `bangkok-traveler-proof-${randomUUID()}`,
    });

    const selected = personalize.json.selected as Record<string, unknown> | undefined;
    const schedule = (selected?.schedule ?? personalize.json.schedule) as unknown;
    const summary = summarizeSchedule(schedule);
    const curated = personalize.json.curatedItinerary as Record<string, unknown> | null | undefined;
    const estimate = personalize.json.estimate as Record<string, unknown> | undefined;
    const mode = String(personalize.json.mode ?? '');
    const outcome = String(personalize.json.outcome ?? selected?.outcome ?? '');
    const destinationScope = String(personalize.json.destinationScope ?? selected?.destinationScope ?? '');

    checks.push({
      name: 'personalize status',
      ok: personalize.status === 200,
      detail: `status=${personalize.status} mode=${mode} outcome=${outcome} scope=${destinationScope}`,
    });
    checks.push({
      name: 'personalize destination scope',
      ok: destinationScope === 'bangkok',
      detail: `destinationScope=${destinationScope || 'missing'}`,
    });
    checks.push({
      name: 'personalize curated attach',
      ok: Boolean(curated && curated.slug === 'bangkok-balanced-first-timer-3d'),
      detail: curated ? `slug=${String(curated.slug)}` : 'missing curatedItinerary',
    });
    checks.push({
      name: 'personalize soft dining meals',
      ok: summary.meals > 0,
      detail: `meals=${summary.meals} labels=${summary.mealLabels.slice(0, 5).join('|') || 'none'}`,
    });
    checks.push({
      name: 'personalize experiences/free attractions',
      ok: summary.experiences > 0 || summary.freeVisits > 0,
      detail: `experiences=${summary.experiences} freeVisits=${summary.freeVisits} sample=${summary.experienceLabels.slice(0, 5).join('|') || 'none'}`,
    });
    checks.push({
      name: 'personalize estimate present',
      ok: Boolean(estimate && estimate.totals),
      detail: estimate?.totals ? 'totals present' : 'no totals',
    });
    checks.push({
      name: 'preview token issued',
      ok: typeof personalize.json.previewToken === 'string' && String(personalize.json.previewToken).length >= 32,
      detail: personalize.json.previewToken ? 'issued' : JSON.stringify(personalize.json).slice(0, 240),
    });

    console.log(JSON.stringify({ baseUrl, checks, personalizeKeys: Object.keys(personalize.json), summary, limitations: personalize.json.limitations }, null, 2));
    if (checks.some((c) => !c.ok)) process.exitCode = 1;
  } finally {
    await nestApp.close();
    if (drizzleClient?.$client?.end) {
      await drizzleClient.$client.end({ timeout: 1 }).catch(() => undefined);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
