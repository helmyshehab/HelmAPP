import { assertCalendarDate, checkOutFrom } from '../src/modules/planner/domain/normalize';
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import {
  accommodationWindows, normalizedHotelName, officialAccommodationIdentities,
  parseAccommodationCandidates, readAccommodationPrice,
  resolveAccommodationProperty, summarizePrices, verifyAccommodationDetail,
  type AccommodationCandidate, type OfficialAccommodationIdentity, type ProviderProperty, type StayWindow,
} from '../src/modules/catalog/domain/accommodation-enrichment.ts';

const options = parseArgs({ options: {
  input: { type: 'string', default: '../../data/imports/thailand/accommodation-candidates.v1.json' },
  export: { type: 'string', default: '../../outputs/accommodation-catalog-enriched.json' },
  'official-identities': { type: 'string', default: '../../data/imports/thailand/accommodation-official-identities.v1.json' },
  budget: { type: 'string', default: '0' },
  limit: { type: 'string', default: '5' },
  months: { type: 'string', default: '1' },
  market: { type: 'string', default: 'eg' },
  weekends: { type: 'boolean', default: false },
  only: { type: 'string', multiple: true, default: [] },
  resample: { type: 'boolean', default: false },
  retry: { type: 'boolean', default: false },
  'check-quota': { type: 'boolean', default: false },
  'check-in': { type: 'string' },
  'install-local-schema': { type: 'boolean', default: false },
} }).values;

function integer(value: string | undefined, min: number, max: number, label: string) {
  if (!value || !/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error(label + ' must be between ' + min + ' and ' + max);
  }
  return Number(value);
}

type Account = {
  plan_name?: string;
  total_searches_left?: number;
  account_rate_limit_per_hour?: number;
  last_hour_searches?: number;
};
type SearchStage = 'discovery' | 'detail';
type Usage = { helmId: string; stage: SearchStage; outcome: string };
type Mode = 'hotel' | 'vacation_rental';
type Market = 'eg' | 'us';
function rateMarket(): Market {
  if (options.market !== 'eg' && options.market !== 'us') throw new Error('Market must be eg or us');
  return options.market;
}
type Evidence = {
  provider?: ProviderProperty; providerObservedAt?: string; officialIdentity?: OfficialAccommodationIdentity;
  reason?: string; stages?: Usage[]; duplicateOf?: string;
};
type StoredCandidate = {
  helm_id: string;
  source_name: string;
  identity_state: 'pending_verification' | 'provider_matched' | 'manual_review_required';
  source_record: AccommodationCandidate;
  evidence: Evidence;
  google_property_token: string | null;
  booking_mode: Mode | null;
  last_checked_at: Date | null;
};
type StoredPrice = {
  helm_id: string; market: string; check_in: string; check_out: string;
  adults: number; children: number; currency: string; total_minor: number;
  before_taxes_minor: number | null; provider_search_id: string; observed_at: Date;
};

class SerpApiBatch {
  readonly usage: Usage[] = [];
  private stopped = false;
  private readonly responses = new Map<string, Record<string, unknown>>();

  constructor(private readonly key: string, private readonly limit: number) {}

  get remaining() { return this.stopped ? 0 : this.limit - this.usage.length; }

  async query(helmId: string, stage: SearchStage, params: Record<string, string>) {
    const cacheKey = JSON.stringify(params);
    const reused = this.responses.get(cacheKey);
    if (reused) return reused;
    for (let attempt = 0; attempt < 2 && this.remaining > 0; attempt++) {
      const entry = { helmId, stage, outcome: 'attempted' };
      this.usage.push(entry);
      const url = new URL('https://serpapi.com/search.json');
      url.search = new URLSearchParams({ engine: 'google_hotels', api_key: this.key, ...params });
      try {
        const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(18_000) });
        entry.outcome = 'http_' + response.status;
        if (response.ok) {
          const json = await response.json() as Record<string, unknown>;
          if (!json.error) {
            this.responses.set(cacheKey, json);
            return json;
          }
          entry.outcome = 'provider_error';
          return null;
        }
        if ([401, 403, 429].includes(response.status)) this.stopped = true;
        if (response.status < 500) return null;
      } catch {
        entry.outcome = 'network_error';
      }
      if (attempt === 0 && this.remaining) {
        await new Promise<void>((resolve) => setTimeout(resolve, 1_000));
      }
    }
    return null;
  }
}

async function getAccount(key: string): Promise<Account> {
  const endpoint = new URL('https://serpapi.com/account.json');
  endpoint.search = new URLSearchParams({ api_key: key });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(8_000) });
      if (response.ok) {
        const account = await response.json() as Account;
        if (Number.isInteger(account.total_searches_left)) return account;
      }
      if (response.status === 401 || response.status === 403) break;
    } catch {
      // Provider errors may contain authentication parameters.
    }
  }
  return {};
}

function params(window: StayWindow, mode: Mode, market: Market = 'eg') {
  return {
    gl: market, hl: 'en', currency: 'USD', adults: '2', children: '0', no_cache: 'true',
    check_in_date: window.checkIn, check_out_date: window.checkOut,
    ...(mode === 'vacation_rental' ? { vacation_rentals: 'true' } : {}),
  };
}

async function loadRows(db: postgres.Sql, ids: string[]) {
  return db.unsafe<StoredCandidate[]>(
    'select * from catalog.accommodation_candidates where helm_id = any($1::text[]) order by ' +
    "case identity_state when 'pending_verification' then 0 when 'provider_matched' then 1 else 2 end, " +
    'last_checked_at nulls first, helm_id',
    [ids],
  );
}

async function review(db: postgres.Sql, id: string, evidence: Evidence) {
  await db.unsafe(
    'update catalog.accommodation_candidates set identity_state = $2, evidence = $3::text::jsonb, ' +
    'last_checked_at = now() where helm_id = $1',
    [id, 'manual_review_required', JSON.stringify(evidence)],
  );
}

async function enrich(db: postgres.Sql, row: StoredCandidate, windows: StayWindow[], batch: SerpApiBatch,
  official?: OfficialAccommodationIdentity) {
  const candidate = row.source_record;
  const hadMatch = row.identity_state === 'provider_matched' && row.google_property_token !== null;
  let property = hadMatch ? row.evidence.provider : undefined;
  let mode = row.booking_mode ?? 'hotel';
  let reason: string | undefined;
  if (!property) {
    const modes: Mode[] = candidate.candidate_type === 'managed_apartment_candidate'
      ? ['hotel', 'vacation_rental'] : ['hotel'];
    let modeCount = 0;
    for (const current of modes) {
      if (batch.remaining < 2) break;
      const search = await batch.query(row.helm_id, 'discovery', {
        ...params(windows[0]!, current), q: (official?.canonicalName ?? candidate.name) + ' ' + candidate.city + ' Thailand',
      });
      if (!search) break;
      modeCount++;
      const lookup = resolveAccommodationProperty(candidate, search, official, current);
      if (lookup.property) {
        property = lookup.property;
        mode = current;
        reason = undefined;
        break;
      }
      reason = lookup.reason;
      if (reason === 'multiple_exact_properties') break;
    }
    if (!property || !batch.remaining) {
      if (reason && (modeCount === modes.length || reason === 'multiple_exact_properties')) {
        await review(db, row.helm_id, { reason, stages: row.evidence.stages });
      }
      return;
    }
  }
  const market = rateMarket();
  for (const window of windows) {
    if (!batch.remaining) break;
    const [previous] = await db.unsafe(
      'select 1 from catalog.accommodation_price_observations where helm_id=$1 and property_token=$2 ' +
      'and market=$5 and check_in=$3::date and check_out=$4::date limit 1',
      [row.helm_id, property.property_token, window.checkIn, window.checkOut, market],
    );
    if (previous && !options.resample) continue;
    const raw = await batch.query(row.helm_id, 'detail', {
      ...params(window, mode, market), property_token: property.property_token,
    });
    if (!raw) continue;
    const verified = verifyAccommodationDetail(candidate, property, raw, official);
    if (!verified) {
      if (!hadMatch) {
        await review(db, row.helm_id, { reason: 'unverified_token_or_location', stages: row.evidence.stages });
      }
      break;
    }
    const [collision] = await db.unsafe<{ helm_id: string }[]>(
      'select helm_id from catalog.accommodation_candidates where google_property_token=$1 and helm_id<>$2 limit 1',
      [verified.property_token, row.helm_id],
    );
    if (collision) {
      await review(db, row.helm_id, {
        reason: 'duplicate_google_property_token', duplicateOf: collision.helm_id,
        stages: row.evidence.stages,
      });
      break;
    }
    const rate = readAccommodationPrice(raw, window, market, verified.property_token);
    const detailSource = raw.search_metadata && typeof raw.search_metadata === 'object'
      ? (raw.search_metadata as { id?: unknown }).id : undefined;
    await db.begin(async (tx) => {
      await tx.unsafe(
        'update catalog.accommodation_candidates set identity_state=$2, google_property_token=$3, ' +
        'booking_mode=$4, evidence=$5::text::jsonb, last_checked_at=now() where helm_id=$1',
        [row.helm_id, 'provider_matched', verified.property_token, mode,
          JSON.stringify({ ...row.evidence, reason: undefined, duplicateOf: undefined,
            provider: verified, source: 'google_hotels', detailSource,
            providerObservedAt: new Date().toISOString(), officialIdentity: official ?? row.evidence.officialIdentity })],
      );
      if (rate) {
        await tx.unsafe(
          'insert into catalog.accommodation_price_observations ' +
          '(helm_id,property_token,market,check_in,check_out,adults,children,currency,before_taxes_minor,total_minor,provider_search_id,observed_at) ' +
          "values ($1,$2,$8,$3,$4,2,0,'USD',$5,$6,$7,now()) on conflict (helm_id,provider_search_id) do nothing",
          [row.helm_id, verified.property_token, window.checkIn, window.checkOut, rate.beforeTaxesMinor, rate.totalMinor, rate.searchId, market],
        );
      }
    });
    property = verified;
  }
}

async function main() {
  const budget = integer(options.budget, 0, 250, 'budget');
  const limit = integer(options.limit, 1, 70, 'limit');
  const months = integer(options.months, 1, 12, 'months');
  rateMarket();
  const input = JSON.parse(readFileSync(options.input!, 'utf8')) as Record<string, unknown>;
  const records = parseAccommodationCandidates(input);
  const officialIdentities = officialAccommodationIdentities.parse(
    JSON.parse(readFileSync(options['official-identities']!, 'utf8')),
  );
  const ids = records.map(({ id }) => id);
  const only = new Set(options.only);
  if ([...only].some((id) => !ids.includes(id))) throw new Error('Unknown HELM candidate ID');
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(dbUrl).hostname)) {
    throw new Error('A local DATABASE_URL is required for the staging batch');
  }
  const root = postgres(dbUrl, { max: 1, connect_timeout: 8, onnotice() {} });
  const now = new Date();
  const exact = options['check-in'];
  if (exact != null) assertCalendarDate(exact, 'check-in');
  const windows = exact
    ? [{ checkIn: exact, checkOut: checkOutFrom(exact, 3) }]
    : accommodationWindows(now, months, options.weekends ?? false);
  const key = (process.env.SERPAPI_KEY ?? process.env.HOTEL_LIVE_QUOTE_SERPAPI_KEY)?.trim();
  let account: Account = {};
  let after: Account = {};
  let batch: SerpApiBatch | undefined;
  let summaryReady = false;
  let locked = false;
  try {
    const [claim] = await root.unsafe<{ acquired: boolean }[]>(
      "select pg_try_advisory_lock(hashtext('helm-accommodation-enrichment-v1')) as acquired",
    );
    if (!claim?.acquired) throw new Error('Another accommodation batch is already running');
    locked = true;
    if (options['install-local-schema']) {
      await root.unsafe(readFileSync(new URL('../../../supabase/migrations/20261213100000_accommodation_candidate_enrichment.sql', import.meta.url), 'utf8'));
    }
    await root.begin(async (tx) => {
      for (const record of records) {
        const inserted = await tx.unsafe(
          'insert into catalog.accommodation_candidates (helm_id,destination_slug,source_name,source_record) ' +
          'values ($1,$2,$3,$4::text::jsonb) on conflict (helm_id) do update set source_record=excluded.source_record ' +
          'where catalog.accommodation_candidates.destination_slug=excluded.destination_slug ' +
          'and catalog.accommodation_candidates.source_name=excluded.source_name returning helm_id',
          [record.id, record.city.toLowerCase(), record.name, JSON.stringify(record)],
        );
        if (!inserted.length) throw new Error('Identity changed for existing candidate ' + record.id);
      }
    });
    summaryReady = true;
    if (budget || options['check-quota']) {
      if (!key) throw new Error('Configure SERPAPI_KEY to run a live batch');
      account = await getAccount(key);
      if (account.total_searches_left == null) throw new Error('Could not verify available SerpApi quota');
      const hourly = account.account_rate_limit_per_hour == null ? budget :
        Math.max(0, account.account_rate_limit_per_hour - (account.last_hour_searches ?? 0));
      batch = new SerpApiBatch(key, Math.min(budget, account.total_searches_left ?? 0, hourly));
      const rows = (await loadRows(root, ids)).filter(({ helm_id, identity_state }) =>
        (!only.size || only.has(helm_id)) && (identity_state !== 'manual_review_required' || options.retry));
      let attemptedProperties = 0;
      for (const row of rows) {
        if (row.helm_id.startsWith('krabi_') && !officialIdentities[row.helm_id]) continue;
        if (attemptedProperties >= limit || !batch.remaining) break;
        const start = batch.usage.length;
        try {
          await enrich(root, row, windows, batch, officialIdentities[row.helm_id]);
        } finally {
          const usage = batch.usage.slice(start);
          if (usage.length) {
            attemptedProperties++;
            await root.unsafe(
              "update catalog.accommodation_candidates set evidence = jsonb_set(evidence, '{stages}', " +
              "coalesce(evidence->'stages', '[]'::jsonb) || $2::text::jsonb), " +
              'last_checked_at=now() where helm_id=$1',
              [row.helm_id, JSON.stringify(usage)],
            );
          }
        }
      }
      after = batch.usage.length ? await getAccount(key) : account;
    }
  } finally {
    try {
      if (summaryReady) await exportCatalog(root, input, ids, now, account, after, batch);
    } finally {
      if (locked) await root.unsafe("select pg_advisory_unlock(hashtext('helm-accommodation-enrichment-v1'))");
      await root.end({ timeout: 2 });
    }
  }
}

async function exportCatalog(db: postgres.Sql, input: Record<string, unknown>, ids: string[], now: Date,
  account: Account, after: Account, batch?: SerpApiBatch) {
  const rows = (await loadRows(db, ids)).sort((a, b) => a.helm_id.localeCompare(b.helm_id));
  const prices = await db.unsafe<StoredPrice[]>(
    'select helm_id, market, check_in::text as check_in, check_out::text as check_out, adults, children, ' +
    'currency, total_minor, before_taxes_minor, provider_search_id, observed_at ' +
    'from catalog.accommodation_price_observations where helm_id=any($1::text[]) ' +
    'order by helm_id,check_in,observed_at desc', [ids],
  );
  const existing = await db.unsafe<{
    id: string; name_en: string; destination: string; external_key: string | null; lifecycle_status: string; mapped: boolean;
  }[]>(
    'select p.id::text, p.name_en, d.slug as destination, p.external_key, p.lifecycle_status, ' +
    'exists (select 1 from catalog.intake_identity_mappings m where m.place_id=p.id ' +
    "  and m.supplier_code='serpapi-google-hotels' and m.approved and m.approved_at is not null) as mapped " +
    'from catalog.places p join catalog.destinations d on d.id=p.destination_id ' +
    "where p.category='accommodation' and d.slug in ('bangkok','phuket','krabi')",
  );
  const exactCatalogPlaces = new Map(existing.filter((place) => place.external_key != null)
    .map((place) => [place.external_key, place]));
  const records = rows.map((row) => {
    const observations = prices.filter((rate) => rate.helm_id === row.helm_id).map((rate) => ({
      ...rate, nights: 3, nightly_usd: Math.round(rate.total_minor / 3) / 100,
      pricing_source: 'SerpApi Google Hotels after taxes and fees',
    }));
    const months = accommodationWindows(now, 12, false).map(({ checkIn }) => checkIn.slice(0, 7));
    const monthlyByMarket = Object.fromEntries(['eg', 'us'].map((market) => [
      market, Object.fromEntries(months.map((month) => {
        const samples = new Map<string, typeof observations[number]>();
        for (const rate of observations) {
          if (rate.market === market && rate.check_in.startsWith(month) && !samples.has(rate.check_in)) {
            samples.set(rate.check_in, rate);
          }
        }
        const rates = [...samples.values()];
        const summary = summarizePrices(rates.map((rate) => Math.round(rate.total_minor / 3)));
        return [month, {
          statistics: summary,
          confidence: summary?.confidence ?? 'insufficient',
          updatedAt: rates.map((rate) => new Date(rate.observed_at).toISOString()).sort().at(-1) ?? null,
        }];
      })),
    ]));
    const property = row.evidence.provider;
    return {
      ...row.source_record,
      verified_data: {
        ...row.source_record.verified_data,
        canonical_name: property?.name ?? null, address: property?.address ?? null,
        latitude: property?.gps_coordinates?.latitude ?? null, longitude: property?.gps_coordinates?.longitude ?? null,
        property_token: row.google_property_token, place_id: property?.place_id ?? null,
        ratings: property?.overall_rating == null ? [] : [
          { source: 'Google Hotels', score: property.overall_rating, scale: 5, count: property.reviews ?? null,
            retrieved_at: row.evidence.providerObservedAt ?? row.last_checked_at },
        ],
        amenities: property?.amenities ?? null, price_observations: observations,
        monthly_forward_samples_by_market_usd_minor: monthlyByMarket,
      },
      enrichment: {
        state: row.identity_state, provider: property ?? null,
        review_required: exactCatalogPlaces.get(row.helm_id)?.lifecycle_status !== 'published' ||
          exactCatalogPlaces.get(row.helm_id)?.mapped !== true,
        reason: row.evidence.reason ?? null, checked_at: row.last_checked_at,
        official_identity_source: row.evidence.officialIdentity ?? null,
        catalog_lifecycle: exactCatalogPlaces.get(row.helm_id)?.lifecycle_status ?? null,
        approved_serpapi_link: exactCatalogPlaces.get(row.helm_id)?.mapped ?? false,
        potential_existing_place_ids: existing.filter((place) =>
          place.destination === row.source_record.city.toLowerCase() &&
          normalizedHotelName(place.name_en) === normalizedHotelName(row.source_name),
        ).map((place) => place.id),
        usage: row.evidence.stages ?? [],
      },
    };
  });
  const report = {
    imported: rows.length,
    providerMatched: rows.filter(({ identity_state }) => identity_state === 'provider_matched').length,
    manualIdentityReview: rows.filter(({ identity_state }) => identity_state === 'manual_review_required').length,
    pendingIdentity: rows.filter(({ identity_state }) => identity_state === 'pending_verification').length,
    awaitingPublishingReview: rows.filter((row) => exactCatalogPlaces.get(row.helm_id)?.lifecycle_status !== 'published').length,
    publishedByBatch: 0,
    publishedMatchingPlaces: rows.filter((row) => exactCatalogPlaces.get(row.helm_id)?.lifecycle_status === 'published').length,
    approvedSerpApiLinks: rows.filter((row) => exactCatalogPlaces.get(row.helm_id)?.mapped === true).length,
    datedPriceObservations: prices.length,
    loggedCatalogSearchAttempts: rows.reduce((total, row) => total + (row.evidence.stages?.length ?? 0), 0),
    propertiesWithAfterTaxPrices: new Set(prices.map(({ helm_id }) => helm_id)).size,
    afterTaxPriceMonthsByMarket: Object.fromEntries(['eg', 'us'].map((market) => [
      market, [...new Set(prices.filter((price) => price.market === market).map(({ check_in }) => check_in.slice(0, 7)))].sort(),
    ])),
    batchApiRequestsAttempted: batch?.usage.length ?? 0,
    serpApiPlan: account.plan_name ?? null,
    serpApiRemaining: after.total_searches_left ?? account.total_searches_left ?? null,
    requestUsage: batch?.usage ?? [],
  };
  mkdirSync(dirname(options.export!), { recursive: true });
  const temp = options.export! + '.partial';
  writeFileSync(temp, JSON.stringify({ ...input, records, report }, null, 2) + '\n');
  renameSync(temp, options.export!);
  console.log(JSON.stringify({ ...report, export: options.export }, null, 2));
}

main().catch((error: unknown) => {
  const safe = error as { code?: string; message?: string; name?: string };
  console.error(JSON.stringify({ error: safe.name ?? 'Error', code: safe.code,
    detail: safe.code ? undefined : safe.message }));
  process.exitCode = 1;
});
