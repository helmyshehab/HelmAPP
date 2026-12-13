import 'reflect-metadata';
import { createDrizzleClient } from '../src/infrastructure/adapters/drizzle/drizzle.client';
import type { AppEnv } from '../src/infrastructure/config/env';
import { PlannerLiveQuoteEvidenceRepository } from '../src/modules/planner/infrastructure/planner-live-quote-evidence.repository';
import { chooseThailandFlightCards, SerpApiThailandFlightsService } from '../src/modules/planner/application/serpapi-thailand-flights.service';

async function main() {
  const database = new URL(process.env.DATABASE_URL ?? '');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(database.hostname)) throw new Error('Local DB required');
  if (!process.env.SERPAPI_KEY?.trim()) throw new Error('The SerpApi test key is required');
  const client = createDrizzleClient(database.toString());
  const env = {
    SERPAPI_KEY: process.env.SERPAPI_KEY.trim(),
    PLANNER_FLIGHT_QUOTE_MAX_CALLS_PER_MONTH: 200,
    PLANNER_FLIGHT_QUOTE_MAX_REQUESTS_PER_SEARCH: 6,
  } as AppEnv;
  const provider = new SerpApiThailandFlightsService(env, new PlannerLiveQuoteEvidenceRepository(client));
  try {
    const legs = [
      { from: 'CAI', to: 'BKK', departures: ['2027-03-15', '2027-03-16'], arriveOn: '2027-03-16', latestArrivalLocal: '18:00' },
      { from: 'BKK', to: 'KBV', departures: ['2027-03-19'], arriveOn: '2027-03-19', nonstop: true, latestArrivalLocal: '18:00' },
      { from: 'DMK', to: 'KBV', departures: ['2027-03-19'], arriveOn: '2027-03-19', nonstop: true, latestArrivalLocal: '18:00' },
      { from: 'HKT', to: 'CAI', departures: ['2027-03-25'] },
    ];
    const deadline = Date.now() + 90_000;
    const observations = await Promise.all(legs.map(async (leg) => {
      const result = await provider.search(leg, deadline);
      const ranked = chooseThailandFlightCards([result]);
      return { from: leg.from, to: leg.to, providerAvailable: result.providerAvailable,
        quotaExhausted: result.quotaExhausted, verified: ranked.bestVerified[0], upgrade: ranked.upgrade?.[0] ?? null, observed: ranked.observations[0] };
    }));
    console.log(JSON.stringify({ observedAt: new Date().toISOString(), adults: 2, observations }, null, 2));
  } finally {
    await client.$client.end({ timeout: 1 });
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.name + ': live flight check failed' : 'Live flight check failed');
  process.exitCode = 1;
});
