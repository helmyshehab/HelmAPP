import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PHUKET_AREA_DRIVE_MINUTES } from '../src/modules/planner/domain/transfers/phuket-area-drive-minutes.v1.ts';

async function main() {
  const env = readFileSync('C:/Users/DELL/Desktop/HelmAPP/.env', 'utf8');
  let databaseUrl = env.split(/\r?\n/).find((l) => l.startsWith('DATABASE_URL='))!.slice(13).trim();
  if (
    (databaseUrl.startsWith('"') && databaseUrl.endsWith('"')) ||
    (databaseUrl.startsWith("'") && databaseUrl.endsWith("'"))
  ) {
    databaseUrl = databaseUrl.slice(1, -1);
  }
  let jwtSecret =
    env.split(/\r?\n/).find((l) => l.startsWith('SUPABASE_JWT_SECRET='))?.slice('SUPABASE_JWT_SECRET='.length).trim() ??
    'test-only-helm-jwt-secret-min-32-chars!!';
  if (
    (jwtSecret.startsWith('"') && jwtSecret.endsWith('"')) ||
    (jwtSecret.startsWith("'") && jwtSecret.endsWith("'"))
  ) {
    jwtSecret = jwtSecret.slice(1, -1);
  }

  const CUSTOMER_ID = '55555555-5555-5555-5555-555555555555';
  process.env.NODE_ENV = 'test';
  process.env.AUTH_PROVIDER = 'mock';
  process.env.SUPABASE_JWT_SECRET = jwtSecret;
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
  process.env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON = JSON.stringify(PHUKET_AREA_DRIVE_MINUTES);

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.ts');
  const { MockAuthAdapter } = await import('../src/infrastructure/adapters/mock/mock-auth.adapter.ts');
  const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');

  const nestApp = await NestFactory.create(AppModule, { logger: false });
  nestApp.setGlobalPrefix('v1');
  await nestApp.listen(0, '127.0.0.1');
  const drizzleClient = nestApp.get(DRIZZLE) as { $client?: { end?: (o?: object) => Promise<void> } };
  const auth = nestApp.get(MockAuthAdapter);
  const token = await auth.issueAccessToken({ userId: CUSTOMER_ID, roles: ['customer'] });
  const baseUrl = await nestApp.getUrl();

  try {
    const res = await fetch(`${baseUrl}/v1/planner/personalize`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        destination: 'phuket',
        dateMode: 'exact',
        checkIn: '2026-08-10',
        checkOut: '2026-08-13',
        adults: 2,
        asOfDate: '2026-08-01',
        clientRequestKey: `dbg-${randomUUID()}`,
      }),
    });
    const json = await res.json();
    console.log(
      JSON.stringify(
        {
          status: res.status,
          outcome: json.outcome,
          mode: json.mode,
          dates: json.datesEvaluated,
          limitations: json.limitations,
          blocking: json.blockingConstraints,
        },
        null,
        2,
      ),
    );
  } finally {
    await nestApp.close();
    await drizzleClient?.$client?.end?.({ timeout: 1 }).catch(() => undefined);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
