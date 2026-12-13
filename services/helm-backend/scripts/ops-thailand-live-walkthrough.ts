import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { THAILAND_LEG_MAX_MINUTES } from '../src/modules/planner/application/serpapi-thailand-flights.service';
import type { ThailandComboGenerateResult } from '../src/modules/planner/application/planner-thailand-combo.service';

const customer = '55555555-5555-5555-5555-555555555555';

async function main() {
  const db = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(db.hostname)) {
    throw new Error('The live walkthrough requires a local test database');
  }
  const useLocalAi = process.argv.includes('--local-ai');
  if (useLocalAi) {
    const model = process.env.PLANNER_THAILAND_LOCAL_AI_MODEL;
    if (!model) throw new Error('Set PLANNER_THAILAND_LOCAL_AI_MODEL to an installed Ollama model');
    const modelInfo = await fetch('http://127.0.0.1:11434/api/show', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    }).catch(() => null);
    if (!modelInfo?.ok) throw new Error('Start Ollama locally and make the configured model available before running this test');
  }
  const key = process.env.SERPAPI_KEY ?? process.env.HOTEL_LIVE_QUOTE_SERPAPI_KEY;
  if (!key) throw new Error('SerpApi key is required');
  const endpoint = new URL('https://serpapi.com/account.json');
  endpoint.searchParams.set('api_key', key);
  const account = await fetch(endpoint, { signal: AbortSignal.timeout(12_000), redirect: 'error' });
  if (!account.ok) throw new Error('Could not check SerpApi account quota');
  const { total_searches_left: remaining } = await account.json() as { total_searches_left?: number };
  if (typeof remaining !== 'number' || remaining <= 0) throw new Error('No searches available on the configured SerpApi account');
  Object.assign(process.env, {
    NODE_ENV: 'test',
    AUTH_PROVIDER: 'mock',
    LOG_LEVEL: 'error',
    PAYMENT_PROVIDER: 'mock',
    PLANNER_PERSONALIZATION_ENABLED: 'true',
    PLANNER_DETERMINISTIC_ENABLED: 'true',
    PLANNER_AI_KILL_SWITCH: useLocalAi ? 'false' : 'true',
    PLANNER_ALL_IN_MOCK_BUDGET_ENABLED: 'false',
    PLANNER_THAILAND_LIVE_COMBO_ENABLED: 'true',
    HOTEL_LIVE_QUOTES_ENABLED: 'true',
    PHUKET_BOOKING_CHECKOUT_ENABLED: 'true',
    PLANNER_LIVE_SEARCH_DEADLINE_MS: '90000',
  });
  const { AppModule } = await import('../src/app.module.ts');
  const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
  const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('v1');
  await app.listen(0, '127.0.0.1');
  const client = app.get(DRIZZLE) as { $client?: { end?: (o?: object) => Promise<void> } };
  const auth = app.get(MockAuthAdapter);
  const token = await auth.issueAccessToken({ userId: customer, roles: ['customer'] });
  const base = await app.getUrl();
  async function post(path: string, body: Record<string, unknown>) {
    const response = await fetch(base + path, {
      method: 'POST', signal: AbortSignal.timeout(120_000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    return { status: response.status, json: await response.json() as Record<string, unknown> };
  }
  try {
    const useMobileRoute = process.argv.includes('--mobile-route');
    const budgetInput = process.argv.find((arg) => arg.startsWith('--budget-egp='))?.slice('--budget-egp='.length);
    const budgetEgp = budgetInput == null ? 120_000 : Number(budgetInput);
    if (!Number.isInteger(budgetEgp) || budgetEgp <= 0 || budgetEgp > 1_000_000) {
      throw new Error('Use --budget-egp with a positive whole amount up to 1000000');
    }
    const request = {
      destination: 'bangkok', dateMode: 'exact', checkIn: '2027-03-16', checkOut: '2027-03-22',
      adults: 2, interests: ['food', 'nature'], departureAirportCode: 'CAI',
      budgetCurrency: 'EGP', budgetAmountMinor: budgetEgp * 100, budgetKind: 'hard_cap',
      budgetInclusions: ['stays', 'flights', 'transfers', 'activities'],
      segments: useMobileRoute
        ? [{ destination: 'bangkok', nights: 3, stayAreaSlug: 'sukhumvit' },
          { destination: 'phuket', nights: 3, stayAreaSlug: 'patong' }]
        : [{ destination: 'bangkok', nights: 2 }, { destination: 'phuket', nights: 4 }],
    };
    const result = await post('/v1/planner/personalize', request);
    const plan = result.json as unknown as ThailandComboGenerateResult;
    const lineItems = (plan.estimate?.lineItems ?? []) as Array<{
      key: string; kind: string; label: string; totalMinor: number | null; currency: string;
    }>;
    const totals = plan.estimate?.totals as { currency: string; groupTotalMinor: number } | undefined;
    const checks = {
      threeEligibleFlights: plan.combo?.live?.legs.length === 3 && plan.combo.live.legs.every(({ verified }) =>
        Boolean(verified?.baggageEvidence && verified.durationMinutes <= THAILAND_LEG_MAX_MINUTES && verified.flights.at(-1)!.arrivalLocal.slice(11) <= '18:00')),
      twoPricedStays: lineItems.filter(({ key }) => key.startsWith('live-hotel-')).length === 2,
      fourTransfers: lineItems.filter(({ key }) => key.startsWith('live-transfer-')).length === 4,
      paidActivity: lineItems.some(({ kind, totalMinor }) => kind === 'experience' && (totalMinor ?? 0) > 0),
      withinBudget: plan.liveBudgetVerified === true && totals?.currency === 'EGP' &&
        totals.groupTotalMinor <= request.budgetAmountMinor,
    };
    console.log(JSON.stringify({
      status: result.status, outcome: plan.outcome, liveBudgetVerified: plan.liveBudgetVerified,
      aiProviderCalls: plan.aiProviderCalls, selectionReason: plan.selectionReason,
      blockers: plan.blockingConstraints ?? result.json.detail,
      segments: request.segments, budgetEgp, quoteExpiresAt: plan.estimate?.quoteExpiresAt,
      limitations: plan.limitations, live: plan.combo?.live, totals, lineItems, checks,
    }, null, 2));
    if (!plan.previewToken || plan.outcome !== 'validated_complete' || !Object.values(checks).every(Boolean)) {
      process.exitCode = 1;
      return;
    }
    const sale = await post('/v1/planner/checkout/prepare', {
      previewToken: plan.previewToken,
      clientRequestKey: 'thailand-live-walkthrough-' + randomUUID(),
      title: 'Thailand live walkthrough',
    });
    console.log(JSON.stringify({
      checkoutPrepareStatus: sale.status,
      prepared: typeof sale.json.offerToken === 'string',
      problem: sale.status >= 400 ? sale.json.detail : undefined,
    }));
    if (sale.status !== 200 || typeof sale.json.offerToken !== 'string') process.exitCode = 1;
    if (plan.alternateOptions?.some(({ selectionKey }) => selectionKey === 'thailand:hotel_upgrade')) {
      const alt = await post('/v1/planner/personalize', { ...request, thailandComboChoice: 'hotel_upgrade' });
      const altPlan = alt.json as unknown as ThailandComboGenerateResult;
      const altTotal = (altPlan.estimate?.totals as { groupTotalMinor?: number } | undefined)?.groupTotalMinor;
      const upgradeVerified = alt.status === 200 && altPlan.liveBudgetVerified === true &&
        typeof altTotal === 'number' && altTotal <= request.budgetAmountMinor;
      console.log(JSON.stringify({ hotelUpgradeStatus: alt.status, upgradeVerified, totalMinor: altTotal }));
      if (!upgradeVerified) process.exitCode = 1;
    }
  } finally {
    await app.close();
    await client.$client?.end?.({ timeout: 1 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.name + ': ' + error.message : 'Live walkthrough failed');
  process.exitCode = 1;
});
