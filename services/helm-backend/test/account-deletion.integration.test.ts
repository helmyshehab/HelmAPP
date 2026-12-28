import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import postgres from 'postgres';
import { listPlainPostgresMigrationFiles } from './support/plain-postgres-migrations.ts';

test('account deletion is owner-scoped, preserves held records and retries auth removal', async (t) => {
  const connection = process.env.DATABASE_URL;
  if (!connection) {
    t.skip('DATABASE_URL not set');
    return;
  }
  const url = new URL(connection);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local disposable Postgres instance');
  const database = 'helm_qa_account_deletion_' + randomUUID().replaceAll('-', '').slice(0, 12);
  const admin = postgres(url.toString(), { max: 1 });
  await admin`create database ${admin(database)}`;
  url.pathname = '/' + database;
  const data = postgres(url.toString(), { max: 1, onnotice: () => undefined });
  const shutdown: Array<() => Promise<unknown>> = [() => data.end({ timeout: 1 })];
  t.after(async () => {
    try {
      for (const stop of shutdown.reverse()) await stop();
    } finally {
      try {
        await admin`drop database ${admin(database)} with (force)`;
      } finally {
        await admin.end({ timeout: 1 });
      }
    }
  });
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  for (const name of listPlainPostgresMigrationFiles(root)) {
    await data.unsafe(readFileSync(new URL('../../../supabase/migrations/' + name, import.meta.url), 'utf8'));
  }

  const travelerId = randomUUID();
  const otherId = randomUUID();
  const administratorId = randomUUID();
  const operatorId = randomUUID();
  const transitionCalls: string[] = [];
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const jwk = { ...await exportJWK(publicKey), alg: 'ES256', kid: 'qa-key' };
  const auth = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/auth/v1/.well-known/jwks.json') {
      return res.end(JSON.stringify({ keys: [jwk] }));
    }
    if (req.method === 'DELETE' && req.headers.authorization === 'Bearer qa-service-key' &&
        req.url === '/auth/v1/admin/users/' + travelerId) {
      transitionCalls.push(req.url);
      res.statusCode = transitionCalls.length === 1 ? 503 : 404;
      return res.end(JSON.stringify({ error_code: transitionCalls.length === 1 ? 'retry' : 'user_not_found' }));
    }
    res.statusCode = 400;
    return res.end('{}');
  });
  await new Promise<void>(resolve => auth.listen(0, '127.0.0.1', resolve));
  shutdown.push(() => new Promise<void>(resolve => auth.close(() => resolve())));
  const address = auth.address();
  assert.ok(address && typeof address !== 'string');
  const authOrigin = 'http://127.0.0.1:' + address.port;
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: url.toString(),
    AUTH_PROVIDER: 'supabase_jwt',
    SUPABASE_URL: authOrigin,
    SUPABASE_JWT_ISSUER: authOrigin + '/auth/v1',
    SUPABASE_SERVICE_ROLE_KEY: 'qa-service-key',
    PAYMENT_PROVIDER: 'mock',
    STORAGE_PROVIDER: 'mock',
    PLANNER_THEANNA_PAYMOB_LIVE_ENABLED: 'false',
    PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED: 'false',
    PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED: 'false',
    PLANNER_BALI_STAY_MOCK_ENABLED: 'false',
  });

  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.ts');
  const { DRIZZLE } = await import('../src/infrastructure/adapters/drizzle/drizzle.client.ts');
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  const dbClient = app.get<{ $client: ReturnType<typeof postgres> }>(DRIZZLE).$client;
  shutdown.push(async () => {
    await app.close();
    await dbClient.end({ timeout: 1 });
  });
  app.setGlobalPrefix('v1');
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const token = (id: string) => new SignJWT({ role: 'authenticated', email: id + '@example.test' })
    .setProtectedHeader({ alg: 'ES256', kid: 'qa-key' })
    .setIssuer(authOrigin + '/auth/v1')
    .setAudience('authenticated').setSubject(id).setExpirationTime('10m').sign(privateKey);
  const [traveler, other, administrator, operator] = await Promise.all(
    [travelerId, otherId, administratorId, operatorId].map(token),
  );
  const request = async (method: string, path: string, bearer?: string) => {
    const response = await fetch(base + '/v1/' + path, {
      method, headers: bearer ? { Authorization: 'Bearer ' + bearer } : {},
    });
    return { status: response.status, body: await response.json() };
  };

  const deletion = 'customer/profile/deletion';
  const queue = 'admin/account-deletions';
  const fulfillment = queue + '/' + travelerId + '/fulfill';
  for (const bearer of [traveler, other, administrator, operator]) {
    const bootstrapped = await request('POST', 'customer/profile/bootstrap', bearer);
    assert.equal(bootstrapped.status, 200, JSON.stringify(bootstrapped.body));
  }
  await data`insert into identity.user_roles (user_id, role) values
    (${administratorId}, 'administrator'), (${operatorId}, 'operator')`;

  assert.equal((await request('POST', deletion)).status, 401);
  assert.equal((await request('POST', deletion, operator)).status, 403);
  assert.equal((await request('POST', fulfillment, administrator)).status, 404);
  const requests = await Promise.all(Array.from({ length: 4 }, () => request('POST', deletion, traveler)));
  assert.ok(requests.every(row => row.status === 202 && row.body.status === 'pending'));
  assert.ok(requests.every(row => row.body.requestedAt === requests[0]!.body.requestedAt));
  assert.deepEqual((await request('GET', deletion, other)).body, { request: null });
  assert.deepEqual((await request('GET', deletion, traveler)).body.request, requests[0]!.body);
  assert.equal((await request('GET', queue, traveler)).status, 403);
  assert.equal((await request('POST', fulfillment, operator)).status, 403);
  assert.deepEqual((await request('GET', queue, administrator)).body.items.map((item: { userId: string }) => item.userId), [travelerId]);

  await data`create table identity.qa_retention (user_id uuid primary key references identity.user_accounts(id) on delete restrict)`;
  await data`insert into identity.qa_retention (user_id) values (${travelerId})`;
  assert.equal((await request('POST', fulfillment, administrator)).status, 409);
  assert.equal((await request('GET', deletion, traveler)).body.request.status, 'pending');
  assert.equal(transitionCalls.length, 0);
  await data`delete from identity.qa_retention where user_id = ${travelerId}`;

  assert.equal((await request('POST', fulfillment, administrator)).status, 503);
  assert.equal((await request('GET', queue, administrator)).body.items[0].status, 'processing');
  assert.equal((await request('POST', 'customer/profile/bootstrap', traveler)).status, 401);
  assert.equal((await request('POST', fulfillment, administrator)).status, 200);
  assert.equal((await request('POST', fulfillment, administrator)).status, 200);
  assert.equal(transitionCalls.length, 2);
  assert.equal((await request('GET', 'me', traveler)).status, 401);
  assert.equal((await request('GET', 'me', other)).status, 200);
  assert.equal((await data`select 1 from identity.user_accounts where id = ${travelerId}`).length, 0);
  assert.equal((await data`select 1 from identity.customer_profiles where user_id = ${travelerId}`).length, 0);
  assert.equal((await data`select 1 from identity.customer_profiles where user_id = ${otherId}`).length, 1);
  const [audit] = await data`select processing_by::text, completed_at is not null as complete
    from identity.account_deletion_requests where user_id = ${travelerId}`;
  assert.deepEqual(audit, { processing_by: administratorId, complete: true });
  assert.equal((await data`select 1 from bookings.demo_trip_bookings`).length, 0);
  assert.equal((await data`select 1 from bookings.payment_intents`).length, 0);
});
