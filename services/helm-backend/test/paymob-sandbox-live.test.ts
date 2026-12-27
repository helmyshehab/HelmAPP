/**
 * Optional Paymob Accept sandbox check. Skips unless test credentials are present.
 * Never logs secrets. Does not create a live charge.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { isPaymobLiveKey, isPaymobTestPublicKey, isPaymobTestSecretKey } from '../src/infrastructure/config/env.ts';

const secret = process.env.PAYMOB_SECRET_KEY ?? '';
const publicKey = process.env.PAYMOB_PUBLIC_KEY ?? '';
const integrationId = process.env.PAYMOB_INTEGRATION_ID ?? '';

test('Paymob sandbox creates one EGP intention with test keys', { timeout: 60_000 }, async (t) => {
  if (!isPaymobTestSecretKey(secret) || !isPaymobTestPublicKey(publicKey) || !/^\d+$/.test(integrationId)) {
    t.skip('Paymob sandbox credentials are not available');
    return;
  }
  if (isPaymobLiveKey(secret) || isPaymobLiveKey(publicKey)) {
    throw new Error('Live Paymob keys are refused');
  }
  const reference = `helm-sandbox-${Date.now()}`;
  const response = await fetch('https://accept.paymob.com/v1/intention/', {
    method: 'POST',
    headers: {
      Authorization: `Token ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: 1000,
      currency: 'EGP',
      payment_methods: [Number(integrationId)],
      items: [{ name: 'HELM sandbox intention', amount: 1000, quantity: 1 }],
      billing_data: {
        first_name: 'Helm', last_name: 'Sandbox', email: 'sandbox@helm.local', phone_number: '+201000000000',
        street: 'NA', building: 'NA', floor: 'NA', apartment: 'NA', city: 'Cairo', country: 'EGY', state: 'Cairo',
      },
      special_reference: reference,
    }),
  });
  const body = await response.json() as { client_secret?: string; intention_order_id?: number };
  assert.equal(response.status, 201, 'Paymob sandbox intention was not created');
  assert.ok(body.client_secret);
  assert.ok(body.intention_order_id);
  const checkout = new URL('https://eg.checkout.paymob.com/');
  checkout.searchParams.set('publicKey', publicKey);
  checkout.searchParams.set('clientSecret', body.client_secret!);
  assert.equal(checkout.hostname, 'eg.checkout.paymob.com');
});
