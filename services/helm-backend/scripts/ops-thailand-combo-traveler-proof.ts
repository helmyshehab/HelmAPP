/**
 * Traveler proof for Bangkok→Phuket combo (Cairo → BKK → HKT → home order).
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { BANGKOK_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/bangkok-area-drive-minutes.v1.ts';
import { PHUKET_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/phuket-area-drive-minutes.v1.ts';

const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';

async function ensureComboStayInventory(databaseUrl: string): Promise<void> {
  const sql = postgres(databaseUrl, { max: 1, onnotice() {} });
  try {
    const durable = await sql`
      select d.slug as dest, count(*)::int as n
      from catalog.places p
      join catalog.destinations d on d.id = p.destination_id
      join catalog.accommodation_units u on u.place_id = p.id
      join pricing.offers o on o.accommodation_unit_id = u.id and o.is_active
      where d.slug in ('bangkok', 'phuket')
        and p.category = 'accommodation'
        and p.lifecycle_status = 'published'
        and p.external_key in (
          'manual:bangkok:sukhumvit-planner-stay',
          'manual:phuket:patong-planner-stay',
          'manual:bangkok:traveler-proof-stay',
          'manual:phuket:traveler-proof-stay'
        )
      group by d.slug
    `;
    const bkk = durable.find((r) => r.dest === 'bangkok')?.n ?? 0;
    const hkt = durable.find((r) => r.dest === 'phuket')?.n ?? 0;
    if (bkk > 0 && hkt > 0) {
      console.log(`combo stays: using durable planner stays (bangkok=${bkk} phuket=${hkt})`);
      return;
    }

    await sql.begin(async (tx) => {
      await tx`select set_config('catalog.content_write_helper', '1', true)`;
      await tx`
        insert into pricing.currencies (code, name_en, name_ar, minor_units)
        values ('THB', 'Thai Baht', 'بات', 2), ('EGP', 'Egyptian Pound', 'جنيه', 2)
        on conflict (code) do nothing
      `;
      await tx`
        insert into pricing.fx_references (base_currency, quote_currency, rate, effective_on, source)
        values ('THB', 'EGP', 1.5, '2026-01-01', 'traveler_proof'),
               ('EGP', 'THB', 0.6667, '2026-01-01', 'traveler_proof')
        on conflict do nothing
      `;

      for (const spec of [
        {
          destSlug: 'bangkok',
          citySlug: 'bangkok',
          areaSlug: 'sukhumvit',
          externalKey: 'manual:combo-proof:sukhumvit-stay',
          placeSlug: 'combo-proof-sukhumvit-stay',
          nameEn: 'Combo Proof Sukhumvit Stay',
          lat: 13.73726,
          lng: 100.56035,
          amount: 3200,
          supplier: 'combo-proof-bkk',
        },
        {
          destSlug: 'phuket',
          citySlug: 'phuket',
          areaSlug: 'patong',
          externalKey: 'manual:combo-proof:patong-stay',
          placeSlug: 'combo-proof-patong-stay',
          nameEn: 'Combo Proof Patong Stay',
          lat: 7.8965,
          lng: 98.2965,
          amount: 2800,
          supplier: 'combo-proof-hkt',
        },
      ] as const) {
        const dest = await tx`
          select d.id as destination_id, c.id as city_id, a.id as area_id
          from catalog.destinations d
          join geo.cities c on c.country_code = d.country_code and c.slug = ${spec.citySlug}
          left join geo.areas a on a.city_id = c.id and a.slug = ${spec.areaSlug}
          where d.slug = ${spec.destSlug}
          limit 1
        `;
        if (!dest[0]?.destination_id || !dest[0]?.city_id || !dest[0]?.area_id) {
          throw new Error(`missing ${spec.destSlug}/${spec.areaSlug} for combo proof stay`);
        }
        const existing = await tx`
          select id from catalog.places where external_key = ${spec.externalKey} limit 1
        `;
        let placeId = existing[0]?.id as string | undefined;
        if (!placeId) {
          const inserted = await tx`
            insert into catalog.places (
              destination_id, city_id, area_id, category, slug, name_en, name_ar,
              external_key, latitude, longitude, lifecycle_status, is_featured
            ) values (
              ${dest[0].destination_id}::uuid, ${dest[0].city_id}::uuid, ${dest[0].area_id}::uuid,
              'accommodation', ${spec.placeSlug}, ${spec.nameEn}, ${spec.nameEn},
              ${spec.externalKey}, ${spec.lat}, ${spec.lng}, 'draft', true
            )
            returning id
          `;
          placeId = inserted[0]!.id as string;
        }
        await tx`
          insert into catalog.place_accommodation_details (
            place_id, accommodation_type, amenities, check_in_time, check_out_time
          ) values (
            ${placeId}::uuid, 'hotel',
            ${tx.json(['accessibility:wheelchair', 'safety:verified', 'min_age:0'])},
            '15:00', '11:00'
          )
          on conflict (place_id) do nothing
        `;
        const lifecycle = await tx`
          select lifecycle_status::text as status from catalog.places where id = ${placeId}::uuid limit 1
        `;
        if (String(lifecycle[0]?.status) !== 'published') {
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
          where place_id = ${placeId}::uuid and slug = 'deluxe' limit 1
        `;
        let unitId = units[0]?.id as string | undefined;
        if (!unitId) {
          const insertedUnit = await tx`
            insert into catalog.accommodation_units (
              place_id, slug, name_en, name_ar, unit_kind, max_occupancy, max_adults, max_children
            ) values (
              ${placeId}::uuid, 'deluxe', 'Deluxe', 'Deluxe', 'room', 3, 2, 1
            )
            returning id
          `;
          unitId = insertedUnit[0]!.id as string;
        }
        const suppliers = await tx`
          select id from pricing.suppliers where code = ${spec.supplier} limit 1
        `;
        let supplierId = suppliers[0]?.id as string | undefined;
        if (!supplierId) {
          const insertedSupplier = await tx`
            insert into pricing.suppliers (code, name_en)
            values (${spec.supplier}, ${spec.nameEn})
            returning id
          `;
          supplierId = insertedSupplier[0]!.id as string;
        }
        const offers = await tx`
          select id from pricing.offers
          where code = 'combo-proof-stay' and accommodation_unit_id = ${unitId}::uuid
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
              'combo-proof-stay', ${spec.nameEn}, 'available', true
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
               'supplier_provided', ${spec.amount}, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
              (${offerId}::uuid, 1, 'base', 'unit', '2a1c', 'per_night',
               'supplier_provided', ${spec.amount}, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified'),
              (${offerId}::uuid, 1, 'cleaning_fee', 'unit', 'any', 'per_stay',
               'supplier_provided', 400, 'THB', 'exclusive', '2026-01-01', null, 'manual_verified')
          `;
        }
      }
    });
    console.log('combo mock stays: ensured');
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

  await ensureComboStayInventory(databaseUrl);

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
  process.env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON = JSON.stringify(PHUKET_AREA_DRIVE_MINUTES);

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
    const rejected = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
      destination: 'bangkok',
      dateMode: 'exact',
      checkIn: '2026-08-10',
      checkOut: '2026-08-14',
      adults: 2,
      asOfDate: '2026-08-01',
      clientRequestKey: `combo-reject-${randomUUID()}`,
      segments: [
        { destination: 'phuket', nights: 2 },
        { destination: 'bangkok', nights: 2 },
      ],
    });
    checks.push({
      name: 'reject phuket-first combo',
      ok: rejected.status === 400 || rejected.status === 422,
      detail: `status=${rejected.status} code=${String(rejected.json.code ?? rejected.json.detail ?? '')}`,
    });

    const personalize = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
      destination: 'bangkok',
      dateMode: 'exact',
      checkIn: '2026-08-10',
      checkOut: '2026-08-14',
      adults: 2,
      interests: ['food', 'culture'],
      asOfDate: '2026-08-01',
      departureAirportCode: 'CAI',
      budgetCurrency: 'EGP',
      displayCurrency: 'EGP',
      budgetAmountMinor: 50000000,
      budgetKind: 'target',
      budgetInclusions: ['stays', 'flights', 'transfers'],
      clientRequestKey: `combo-proof-${randomUUID()}`,
      segments: [
        { destination: 'bangkok', nights: 2 },
        { destination: 'phuket', nights: 2 },
      ],
    });

    const combo = personalize.json.combo as Record<string, unknown> | undefined;
    const schedule = (personalize.json.schedule ?? []) as Array<Record<string, unknown>>;
    const domestic = schedule.some((s) => String(s.label ?? '').includes('BKK') && String(s.label ?? '').includes('HKT'));
    const order = Array.isArray(combo?.order) ? (combo!.order as string[]) : [];

    checks.push({
      name: 'combo personalize status',
      ok: personalize.status === 200,
      detail: `status=${personalize.status} outcome=${String(personalize.json.outcome ?? '')}`,
    });
    checks.push({
      name: 'combo order bangkok then phuket',
      ok: order[0] === 'bangkok' && order[1] === 'phuket',
      detail: `order=${order.join('→') || 'missing'}`,
    });
    checks.push({
      name: 'domestic BKK→HKT stop present',
      ok: domestic,
      detail: domestic ? 'found' : 'missing transfer stop',
    });
    checks.push({
      name: 'preview token issued',
      ok: typeof personalize.json.previewToken === 'string' && String(personalize.json.previewToken).length >= 32,
      detail: personalize.json.previewToken ? 'issued' : JSON.stringify(personalize.json).slice(0, 240),
    });

    const openJaw = (combo?.openJaw ?? null) as Record<string, unknown> | null;
    const limitations = (personalize.json.limitations ?? []) as Array<Record<string, unknown>>;
    const openJawWired = openJaw?.wired === true;
    const hasOpenJawLimitation = limitations.some((l) =>
      String(l.code ?? '').includes('open_jaw') || String(l.code ?? '').includes('domestic_synthetic'),
    );
    const estimate = personalize.json.estimate as Record<string, unknown> | null;
    const lineItems = Array.isArray((estimate as { lineItems?: unknown })?.lineItems)
      ? ((estimate as { lineItems: unknown[] }).lineItems)
      : [];
    const hasOutbound = lineItems.some((l) => JSON.stringify(l).includes('flight-cai-bkk-outbound'));
    const hasReturn = lineItems.some((l) => JSON.stringify(l).includes('flight-hkt-cai-return'));
    const hasDomestic = lineItems.some((l) => JSON.stringify(l).includes('flight-bkk-hkt-domestic'));

    checks.push({
      name: 'mock open-jaw wired on combo',
      ok: openJawWired,
      detail: `wired=${String(openJaw?.wired)} outbound=${String(openJaw?.outboundQuoteId)} return=${String(openJaw?.returnQuoteId)} limitations=${hasOpenJawLimitation}`,
    });
    checks.push({
      name: 'segments matched (not no_match)',
      ok: String(personalize.json.outcome) !== 'no_match',
      detail: `outcome=${String(personalize.json.outcome)} segments=${JSON.stringify(combo?.segmentOutcomes ?? [])}`,
    });
    checks.push({
      name: 'estimate includes open-jaw + domestic legs',
      ok: hasOutbound && hasReturn && hasDomestic,
      detail: `outbound=${hasOutbound} return=${hasReturn} domestic=${hasDomestic} lines=${lineItems.length}`,
    });
    checks.push({
      name: 'open-jaw/domestic limitations explicit',
      ok: hasOpenJawLimitation || limitations.some((l) => String(l.code ?? '').includes('thailand_combo')),
      detail: limitations.map((l) => String(l.code ?? '')).filter((c) => c.includes('combo') || c.includes('open_jaw') || c.includes('domestic')).join(',') || 'none',
    });

    console.log(JSON.stringify({ baseUrl, checks, combo, limitations: personalize.json.limitations }, null, 2));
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
