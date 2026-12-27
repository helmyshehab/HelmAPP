import assert from 'node:assert/strict';
import test from 'node:test';
import { paymobProcessedHmacPayload } from '../src/infrastructure/adapters/paymob/paymob-hmac.ts';

test('Paymob processed callback HMAC concatenates the documented field order', () => {
  const payload = paymobProcessedHmacPayload({
    amount_cents: 100000,
    created_at: '2024-06-13T11:33:44.592345',
    currency: 'EGP',
    error_occured: false,
    has_parent_transaction: false,
    id: 192036465,
    integration_id: 4097558,
    is_3d_secure: true,
    is_auth: false,
    is_capture: false,
    is_refunded: false,
    is_standalone_payment: true,
    is_voided: false,
    order: { id: 217503754 },
    owner: 302852,
    pending: false,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
    success: true,
  });
  assert.equal(
    payload,
    '1000002024-06-13T11:33:44.592345EGPfalsefalse1920364654097558truefalsefalsefalsetruefalse217503754302852false2346MasterCardcardtrue',
  );
});
