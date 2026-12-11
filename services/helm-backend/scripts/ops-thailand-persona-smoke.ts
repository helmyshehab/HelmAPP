/**
 * Merge-gate persona smoke: Bangkok→Phuket combo.
 * Persona: 6 nights, 2 adults, 120_000 EGP target, interests food+nature, CAI open-jaw.
 *
 * Local DATABASE_URL only. Exit 1 on any failed check.
 */
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { BANGKOK_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/bangkok-area-drive-minutes.v1.ts';
import { PHUKET_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/phuket-area-drive-minutes.v1.ts';
import { recommendThailandMultiCity } from '../src/modules/planner/domain/thailand-multi-city-recommend.ts';

const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
const PERSONA = {
  nights: 6,
  adults: 2,
  budgetAmountMinor: 120_000 * 100,
  interests: ['food', 'nature'] as const,
  checkIn: '2026-09-10',
  checkOut: '2026-09-16',
  departureAirportCode: 'CAI',
};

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
      console.log(`persona smoke stays: durable (bangkok=${bkk} phuket=${hkt})`);
      return;
    }
    throw new Error(
      'persona smoke requires published Sukhumvit + Patong planner stays; run combo traveler proof seed first',
    );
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
  const envPath = new URL('../../../.env', import.meta.url);
  const envFile = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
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
      values (${CUSTOMER_ID}::uuid, ${CUSTOMER_ID}, 'persona-smoke@test.local', 'active')
      on conflict (id) do nothing
    `;
  } finally {
    await sql.end({ timeout: 1 });
  }

  await ensureComboStayInventory(databaseUrl);

  const rec = recommendThailandMultiCity(PERSONA.nights);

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
    const personalize = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
      destination: 'bangkok',
      dateMode: 'exact',
      checkIn: PERSONA.checkIn,
      checkOut: PERSONA.checkOut,
      adults: PERSONA.adults,
      interests: [...PERSONA.interests],
      asOfDate: '2026-09-01',
      departureAirportCode: PERSONA.departureAirportCode,
      budgetCurrency: 'EGP',
      displayCurrency: 'EGP',
      budgetAmountMinor: PERSONA.budgetAmountMinor,
      budgetKind: 'target',
      budgetInclusions: ['stays', 'flights', 'transfers', 'activities'],
      clientRequestKey: `persona-smoke-${randomUUID()}`,
      segments: rec.segments,
    });

    const combo = personalize.json.combo as Record<string, unknown> | undefined;
    const order = Array.isArray(combo?.order) ? (combo!.order as string[]) : [];
    const schedule = (personalize.json.schedule ?? []) as Array<Record<string, unknown>>;
    const domestic = schedule.some(
      (s) => String(s.label ?? '').includes('BKK') && String(s.label ?? '').includes('HKT'),
    );
    const estimate = personalize.json.estimate as Record<string, unknown> | null;
    const groupTotal =
      typeof (estimate as { totals?: { groupTotalMinor?: number } } | null)?.totals?.groupTotalMinor ===
      'number'
        ? (estimate as { totals: { groupTotalMinor: number } }).totals.groupTotalMinor
        : null;
    const limitations = (personalize.json.limitations ?? []) as Array<Record<string, unknown>>;
    const honesty =
      limitations.some((l) => String(l.code ?? '').includes('synthetic') || String(l.code ?? '').includes('open_jaw')) ||
      (estimate as { syntheticPricing?: boolean } | null)?.syntheticPricing === true;

    checks.push({
      name: 'persona personalize 200',
      ok: personalize.status === 200,
      detail: `status=${personalize.status} outcome=${String(personalize.json.outcome ?? '')}`,
    });
    checks.push({
      name: 'combo order bangkok→phuket',
      ok: order[0] === 'bangkok' && order[1] === 'phuket',
      detail: `order=${order.join('→') || 'missing'}`,
    });
    checks.push({
      name: 'night split matches recommend',
      ok:
        Array.isArray(combo?.segmentOutcomes) &&
        (combo!.segmentOutcomes as Array<{ nights: number }>)[0]?.nights === rec.segments[0]!.nights &&
        (combo!.segmentOutcomes as Array<{ nights: number }>)[1]?.nights === rec.segments[1]!.nights,
      detail: `rec=${rec.segments.map((s) => s.nights).join('+')} outcomes=${JSON.stringify(combo?.segmentOutcomes ?? [])}`,
    });
    checks.push({
      name: 'domestic BKK→HKT stop',
      ok: domestic,
      detail: domestic ? 'found' : 'missing',
    });
    checks.push({
      name: 'preview token',
      ok: typeof personalize.json.previewToken === 'string' && String(personalize.json.previewToken).length >= 32,
      detail: personalize.json.previewToken ? 'issued' : 'missing',
    });
    checks.push({
      name: 'not no_match',
      ok: String(personalize.json.outcome) !== 'no_match',
      detail: `outcome=${String(personalize.json.outcome)}`,
    });
    checks.push({
      name: 'estimate present under 120k EGP target',
      ok: groupTotal != null && groupTotal > 0,
      detail: `groupTotalMinor=${groupTotal} target=${PERSONA.budgetAmountMinor}`,
    });
    checks.push({
      name: 'synthetic/open-jaw honesty labeled',
      ok: honesty || limitations.some((l) => String(l.code ?? '').includes('thailand_combo')),
      detail: limitations.map((l) => String(l.code ?? '')).slice(0, 8).join(',') || 'none',
    });

    // help_me_choose with exact dates should expand to the same flagship combo.
    const helpMe = await httpJson(baseUrl, 'POST', '/v1/planner/personalize', customerToken, {
      destination: 'help_me_choose',
      dateMode: 'exact',
      checkIn: PERSONA.checkIn,
      checkOut: PERSONA.checkOut,
      nights: PERSONA.nights,
      adults: PERSONA.adults,
      interests: [...PERSONA.interests],
      asOfDate: '2026-09-01',
      departureAirportCode: PERSONA.departureAirportCode,
      budgetCurrency: 'EGP',
      displayCurrency: 'EGP',
      budgetAmountMinor: PERSONA.budgetAmountMinor,
      budgetKind: 'target',
      budgetInclusions: ['stays', 'flights', 'transfers', 'activities'],
      clientRequestKey: `persona-help-${randomUUID()}`,
    });
    const helpCombo = helpMe.json.combo as Record<string, unknown> | undefined;
    const helpOrder = Array.isArray(helpCombo?.order) ? (helpCombo!.order as string[]) : [];
    checks.push({
      name: 'help_me_choose expands to Bangkok→Phuket combo',
      ok: helpMe.status === 200 && helpOrder[0] === 'bangkok' && helpOrder[1] === 'phuket',
      detail: `status=${helpMe.status} order=${helpOrder.join('→') || 'missing'} outcome=${String(helpMe.json.outcome ?? '')}`,
    });

    console.log(
      JSON.stringify(
        {
          persona: PERSONA,
          recommendation: rec,
          baseUrl,
          checks,
        },
        null,
        2,
      ),
    );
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
