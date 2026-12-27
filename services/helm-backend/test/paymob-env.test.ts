import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEnv } from '../src/infrastructure/config/env.ts';

const base = {
  NODE_ENV: 'test',
  AUTH_PROVIDER: 'mock',
  SUPABASE_JWT_SECRET: 'test-only-helm-jwt-secret-min-32-chars!!',
  PAYMENT_PROVIDER: 'paymob_sandbox',
  PAYMOB_API_KEY: 'test-api-key',
  PAYMOB_HMAC_SECRET: 'test-hmac',
  PAYMOB_INTEGRATION_ID: '1234567',
};

test('Paymob sandbox accepts Egypt and legacy test key prefixes', () => {
  const egypt = loadEnv({
    ...base,
    PAYMOB_SECRET_KEY: 'egy_sk_test_fixture',
    PAYMOB_PUBLIC_KEY: 'egy_pk_test_fixture',
  });
  assert.equal(egypt.PAYMENT_PROVIDER, 'paymob_sandbox');
  const legacy = loadEnv({
    ...base,
    PAYMOB_SECRET_KEY: 'sk_test_fixture',
    PAYMOB_PUBLIC_KEY: 'pk_test_fixture',
  });
  assert.equal(legacy.PAYMENT_PROVIDER, 'paymob_sandbox');
});

test('Paymob sandbox refuses live keys and non-test mode', () => {
  assert.throws(() => loadEnv({
    ...base,
    PAYMOB_SECRET_KEY: 'egy_sk_live_fixture',
    PAYMOB_PUBLIC_KEY: 'egy_pk_test_fixture',
  }), /test secret and public keys|Live Paymob keys/);
  assert.throws(() => loadEnv({
    ...base,
    NODE_ENV: 'development',
    PAYMOB_SECRET_KEY: 'egy_sk_test_fixture',
    PAYMOB_PUBLIC_KEY: 'egy_pk_test_fixture',
  }), /NODE_ENV=test/);
});

test('Theanna pilot accepts only one approval in test mode with shared stay flags off', () => {
  const keys = { ...base, PAYMOB_SECRET_KEY: 'egy_sk_test_fixture', PAYMOB_PUBLIC_KEY: 'egy_pk_test_fixture' };
  const approval = {
    quoteId: 'b72b1b88-0368-4623-901d-2fa83a398602',
    travelerId: '55555555-5555-5555-5555-555555555555',
    revision: 1,
  };
  const enabled = { ...keys, PLANNER_THEANNA_SANDBOX_APPROVAL: JSON.stringify(approval) };
  assert.equal(loadEnv(keys).PLANNER_THEANNA_SANDBOX_APPROVAL, undefined);
  assert.deepEqual(loadEnv(enabled).PLANNER_THEANNA_SANDBOX_APPROVAL, approval);
  for (const flag of ['PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED', 'PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED',
    'PLANNER_BALI_STAY_MOCK_ENABLED']) {
    assert.throws(() => loadEnv({ ...enabled, [flag]: 'true' }), /Theanna approval requires/);
  }
  for (const change of [{ NODE_ENV: 'development' }, { PAYMENT_PROVIDER: 'mock' }]) {
    assert.throws(() => loadEnv({ ...enabled, ...change }), /Theanna approval requires/);
  }
  assert.throws(() => loadEnv({ ...enabled, PLANNER_THEANNA_SANDBOX_APPROVAL: JSON.stringify([approval, approval]) }));
  assert.throws(() => loadEnv({ ...enabled, PLANNER_THEANNA_SANDBOX_APPROVAL: JSON.stringify({ ...approval, revision: 0 }) }));
});

test('Theanna live checkout requires production configuration and defaults off', () => {
  // These fake values exercise startup validation only. They are never sent to Paymob.
  const live = {
    ...base,
    NODE_ENV: 'production',
    AUTH_PROVIDER: 'supabase_jwt',
    DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/postgres',
    PAYMENT_PROVIDER: 'paymob_live',
    PAYMOB_SECRET_KEY: 'egy_sk_live_fixture',
    PAYMOB_PUBLIC_KEY: 'egy_pk_live_fixture',
    PAYMOB_NOTIFICATION_URL: 'https://checkout.example.com/v1/planner/checkout/paymob/callback',
    PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL: JSON.stringify({
      quoteId: 'b72b1b88-0368-4623-901d-2fa83a398602',
      travelerId: '55555555-5555-5555-5555-555555555555',
      revision: 1,
      totalMinor: 1_250_000,
    }),
  };
  assert.equal(loadEnv(live).PLANNER_THEANNA_PAYMOB_LIVE_ENABLED, 'false');
  assert.equal(loadEnv({ ...live, PLANNER_THEANNA_PAYMOB_LIVE_ENABLED: 'true' }).PAYMENT_PROVIDER, 'paymob_live');
  for (const override of [
    { NODE_ENV: 'test' },
    { AUTH_PROVIDER: 'mock' },
    { PAYMOB_SECRET_KEY: 'egy_sk_test_fixture' },
    { PAYMOB_PUBLIC_KEY: 'egy_pk_test_fixture' },
    { PAYMOB_NOTIFICATION_URL: undefined },
    { PAYMOB_NOTIFICATION_URL: 'http://checkout.example.com/v1/planner/checkout/paymob/callback' },
    { PAYMOB_BASE_URL: 'http://127.0.0.1:18080' },
    { PAYMOB_CHECKOUT_URL: 'https://eg.checkout.paymob.com.example.com/' },
    { PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL: undefined },
    { PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED: 'true' },
    { PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED: 'true' },
    { PLANNER_BALI_STAY_MOCK_ENABLED: 'true' },
    { PAYMENT_PROVIDER: 'mock' },
  ]) {
    assert.throws(() => loadEnv({ ...live, ...override }));
  }
});
