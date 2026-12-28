import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { paymobProcessedHmac } from '../../src/infrastructure/adapters/paymob/paymob-hmac.ts';

export const PAYMOB_FIXTURE = {
  secretKey: 'sk_test_fixture_paymob_secret',
  publicKey: 'pk_test_fixture_paymob_public',
  apiKey: 'fixture_paymob_api_key',
  hmacSecret: 'fixture_paymob_hmac_secret',
  integrationId: '424242',
};

type Intention = {
  orderId: number;
  merchantReference: string;
  amountMinor: number;
  notificationUrl: string | null;
};

type Transaction = {
  id: number;
  orderId: number;
  merchantReference: string;
  amountMinor: number;
  success: boolean;
  pending: boolean;
  isLive?: boolean;
  refundedAmountMinor: number;
};

type RefundChild = {
  id: number;
  parentId: number;
  orderId: number;
  merchantReference: string;
  amountMinor: number;
};

export type PaymobFixture = {
  baseUrl: string;
  checkoutUrl: string;
  intentionCalls: number;
  latestIntentionExpiration?: number;
  refundCalls: number;
  loseNextIntentionResponse(): void;
  pauseNextRefund(): { received: Promise<void>; release(): void };
  close(): Promise<void>;
  complete(merchantReference: string, outcome: 'success' | 'decline', deliverCallback: boolean, isLive?: boolean): Promise<Transaction>;
  callbackBody(transaction: Transaction): Record<string, unknown>;
  sign(transaction: Transaction): string;
  loseNextRefundResponse(): void;
};

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function transactionObject(transaction: Transaction) {
  return {
    id: transaction.id,
    pending: transaction.pending,
    amount_cents: transaction.amountMinor,
    success: transaction.success,
    is_auth: false,
    is_capture: false,
    is_standalone_payment: true,
    is_voided: false,
    is_refunded: transaction.refundedAmountMinor > 0,
    is_3d_secure: true,
    integration_id: Number(PAYMOB_FIXTURE.integrationId),
    has_parent_transaction: false,
    order: { id: transaction.orderId, merchant_order_id: transaction.merchantReference },
    created_at: '2026-12-27T10:00:00.000000',
    currency: 'EGP',
    source_data: { pan: '2346', type: 'card', sub_type: 'MasterCard' },
    error_occured: !transaction.success,
    is_live: transaction.isLive ?? false,
    refunded_amount_cents: transaction.refundedAmountMinor,
    owner: 1,
    is_refund: false,
  };
}

export async function startPaymobFixture(): Promise<PaymobFixture> {
  const intentions = new Map<string, Intention>();
  const transactions = new Map<string, Transaction>();
  const lastRefunds = new Map<string, RefundChild>();
  const parentsById = new Map<number, Transaction>();
  let nextOrder = 900000;
  let nextTransaction = 800000;
  let loseRefund = false;
  let loseIntention = false;
  let pauseRefund: (() => Promise<void>) | undefined;
  const fixture: PaymobFixture = {
    baseUrl: '',
    checkoutUrl: '',
    intentionCalls: 0,
    refundCalls: 0,
    loseNextIntentionResponse: () => { loseIntention = true; },
    pauseNextRefund: () => {
      const received = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      pauseRefund = () => { received.resolve(); return resume.promise; };
      return { received: received.promise, release: resume.resolve };
    },
    close: async () => undefined,
    complete: async () => { throw new Error('fixture not started'); },
    callbackBody: (transaction) => ({ type: 'TRANSACTION', obj: transactionObject(transaction) }),
    sign: (transaction) => paymobProcessedHmac(transactionObject(transaction), PAYMOB_FIXTURE.hmacSecret),
    loseNextRefundResponse: () => { loseRefund = true; },
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const raw = req.method === 'GET' ? '' : await readBody(req);
    const body = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    if (req.method === 'POST' && url.pathname === '/v1/intention/') {
      if (req.headers.authorization !== `Token ${PAYMOB_FIXTURE.secretKey}`) return json(res, 401, { detail: 'unauthorized' });
      const merchantReference = String(body.special_reference ?? '');
      if (!merchantReference || intentions.has(merchantReference)) return json(res, 400, { detail: 'reference' });
      const intention = {
        orderId: nextOrder++,
        merchantReference,
        amountMinor: Number(body.amount),
        notificationUrl: typeof body.notification_url === 'string' ? body.notification_url : null,
      };
      fixture.intentionCalls += 1;
      fixture.latestIntentionExpiration = typeof body.expiration === 'number' ? body.expiration : undefined;
      intentions.set(merchantReference, intention);
      if (loseIntention) {
        loseIntention = false;
        res.destroy();
        return;
      }
      return json(res, 201, {
        id: `pi_test_${intention.orderId}`,
        intention_order_id: intention.orderId,
        client_secret: `csk_test_${intention.orderId}`,
        special_reference: merchantReference,
      });
    }
    if (req.method === 'GET' && url.pathname === '/checkout') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('Paymob fixture checkout');
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/tokens') {
      if (body.api_key !== PAYMOB_FIXTURE.apiKey) return json(res, 401, { detail: 'unauthorized' });
      return json(res, 200, { token: 'fixture-auth-token' });
    }
    if (req.method === 'POST' && url.pathname === '/api/ecommerce/orders/transaction_inquiry') {
      const merchantReference = String(body.merchant_order_id ?? '');
      const transaction = transactions.get(merchantReference);
      if (!transaction) return json(res, 404, { detail: 'not found' });
      const refund = lastRefunds.get(merchantReference);
      if (!refund) return json(res, 200, transactionObject(transaction));
      return json(res, 200, {
        ...transactionObject(transaction),
        id: refund.id,
        amount_cents: refund.amountMinor,
        is_refund: true,
        is_refunded: false,
        has_parent_transaction: true,
        parent_transaction: refund.parentId,
        refunded_amount_cents: 0,
      });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/acceptance/transactions/')) {
      const id = Number(url.pathname.slice('/api/acceptance/transactions/'.length));
      const transaction = parentsById.get(id);
      if (!transaction) return json(res, 404, { detail: 'not found' });
      return json(res, 200, transactionObject(transaction));
    }
    if (req.method === 'POST' && url.pathname === '/api/acceptance/void_refund/refund') {
      if (req.headers.authorization !== `Token ${PAYMOB_FIXTURE.secretKey}`) return json(res, 401, { detail: 'unauthorized' });
      fixture.refundCalls += 1;
      const pause = pauseRefund;
      pauseRefund = undefined;
      if (pause) await pause();
      const transaction = [...transactions.values()].find((row) => String(row.id) === String(body.transaction_id));
      const amount = Number(body.amount_cents);
      if (!transaction || !transaction.success || transaction.refundedAmountMinor + amount > transaction.amountMinor) {
        return json(res, 400, { message: 'refund refused' });
      }
      transaction.refundedAmountMinor += amount;
      const refundId = nextTransaction++;
      lastRefunds.set(transaction.merchantReference, {
        id: refundId,
        parentId: transaction.id,
        orderId: transaction.orderId,
        merchantReference: transaction.merchantReference,
        amountMinor: amount,
      });
      if (loseRefund) {
        loseRefund = false;
        res.destroy();
        return;
      }
      return json(res, 200, { id: refundId, success: true, pending: false, amount_cents: amount, currency: 'EGP' });
    }
    json(res, 404, { detail: 'missing' });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('fixture did not bind');
  fixture.baseUrl = `http://127.0.0.1:${address.port}`;
  fixture.checkoutUrl = `${fixture.baseUrl}/checkout`;
  fixture.close = () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  fixture.complete = async (merchantReference, outcome, deliverCallback, isLive = false) => {
    const intention = intentions.get(merchantReference);
    if (!intention) throw new Error(`unknown reference ${merchantReference}`);
    const transaction: Transaction = {
      id: nextTransaction++,
      orderId: intention.orderId,
      merchantReference,
      amountMinor: intention.amountMinor,
      success: outcome === 'success',
      pending: false,
      isLive,
      refundedAmountMinor: 0,
    };
    transactions.set(merchantReference, transaction);
    parentsById.set(transaction.id, transaction);
    if (deliverCallback && intention.notificationUrl) {
      const hmac = fixture.sign(transaction);
      const target = new URL(intention.notificationUrl);
      target.searchParams.set('hmac', hmac);
      await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fixture.callbackBody(transaction)),
      });
    }
    return transaction;
  };
  return fixture;
}
