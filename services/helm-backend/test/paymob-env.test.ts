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
