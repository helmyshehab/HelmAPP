import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV, type AppEnv, type PaymobProvider } from '../../config/env';
import type {
  PaymentIntent,
  PaymentPort,
  PaymentSession,
  ProviderPaymentSnapshot,
  RefundRequest,
  RefundResult,
} from '../../ports/payment.port';
import { paymobHmacMatches } from './paymob-hmac';

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Json : null;
}

function text(value: unknown): string | null {
  if (value == null) return null;
  const out = String(value).trim();
  return out.length > 0 ? out : null;
}

function bool(value: unknown): boolean {
  return value === true || value === 'true';
}

function minor(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : Number.NaN;
}

/**
 * Paymob Egypt adapter. Startup configuration separates test and live credentials.
 * Hosted redirects are informational. Settlement uses verified provider evidence.
 */
@Injectable()
export class PaymobPaymentAdapter implements PaymentPort {
  get provider(): PaymobProvider {
    return this.env.PAYMENT_PROVIDER === 'paymob_live' ? 'paymob_live' : 'paymob_sandbox';
  }

  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  async createSession(intent: PaymentIntent): Promise<PaymentSession> {
    if (this.provider === 'paymob_live' && this.env.PLANNER_THEANNA_PAYMOB_LIVE_ENABLED !== 'true') {
      return this.failed(intent, 'Theanna live checkout is disabled');
    }
    if (intent.purpose !== 'full' || intent.currency !== 'EGP' || !intent.amountMinor || !intent.merchantReference) {
      return this.failed(intent, 'Paymob collects one full EGP stay payment');
    }
    if (!intent.billing?.phoneNumber) {
      return this.failed(intent, 'Paymob requires a traveler phone number');
    }
    const expiration = intent.expiresAt == null ? undefined : Math.floor((Date.parse(intent.expiresAt) - Date.now()) / 1000);
    if (this.provider === 'paymob_live' && (!expiration || !Number.isFinite(expiration) || expiration < 1)) {
      return this.failed(intent, 'The live checkout offer has expired');
    }
    const response = await this.request('POST', '/v1/intention/', {
      amount: intent.amountMinor,
      currency: 'EGP',
      payment_methods: [Number(this.env.PAYMOB_INTEGRATION_ID)],
      items: [{ name: 'HELM staff stay quote', amount: intent.amountMinor, quantity: 1 }],
      billing_data: {
        first_name: intent.billing.firstName,
        last_name: intent.billing.lastName,
        email: intent.billing.email,
        phone_number: intent.billing.phoneNumber,
        street: 'NA',
        building: 'NA',
        floor: 'NA',
        apartment: 'NA',
        city: 'NA',
        country: 'EGY',
        state: 'NA',
      },
      special_reference: intent.merchantReference,
      ...(expiration ? { expiration } : {}),
      ...(intent.notificationUrl ? { notification_url: intent.notificationUrl } : {}),
      ...(intent.redirectionUrl ? { redirection_url: intent.redirectionUrl } : {}),
    }, { Authorization: `Token ${this.env.PAYMOB_SECRET_KEY}` });
    if (!response.ok) {
      return this.failed(intent, 'Paymob did not create a checkout session');
    }
    const body = asRecord(response.body);
    const clientSecret = text(body?.client_secret);
    const orderId = text(body?.intention_order_id) ?? (this.provider === 'paymob_sandbox' ? text(body?.id) : null);
    if (!clientSecret || !orderId) {
      return this.failed(intent, 'Paymob checkout session was incomplete');
    }
    const checkout = new URL(this.env.PAYMOB_CHECKOUT_URL ?? 'https://eg.checkout.paymob.com/');
    checkout.searchParams.set('publicKey', this.env.PAYMOB_PUBLIC_KEY ?? '');
    checkout.searchParams.set('clientSecret', clientSecret);
    return {
      provider: this.provider,
      sessionId: orderId,
      status: 'ready',
      clientPayload: {
        checkoutUrl: checkout.toString(),
        merchantReference: intent.merchantReference,
        amountMinor: intent.amountMinor,
        currency: 'EGP',
      },
    };
  }

  verifyProcessedCallback(body: unknown, hmac: string): ProviderPaymentSnapshot | null {
    const root = asRecord(body);
    const obj = asRecord(root?.obj) ?? root;
    if (!obj || !this.env.PAYMOB_HMAC_SECRET) return null;
    if (!paymobHmacMatches(obj, this.env.PAYMOB_HMAC_SECRET, hmac)) return null;
    return this.snapshot(obj);
  }

  async lookupPayment(query: {
    merchantReference: string;
    providerOrderId: string | null;
  }): Promise<ProviderPaymentSnapshot | null> {
    const token = await this.authToken();
    const response = await this.request('POST', '/api/ecommerce/orders/transaction_inquiry', {
      auth_token: token,
      merchant_order_id: query.merchantReference,
      ...(query.providerOrderId ? { order_id: query.providerOrderId } : {}),
    }, { Authorization: `Bearer ${token}` });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Paymob status lookup failed');
    const body = asRecord(response.body);
    if (!body) return null;
    // Inquiry returns the last transaction. After a refund that is the refund child,
    // so settlement and reconciliation must read the parent charge.
    if (bool(body.is_refund) || bool(body.has_parent_transaction)) {
      const parentId = text(body.parent_transaction);
      if (!parentId) throw new Error('Paymob status lookup failed');
      const parent = await this.request('GET', `/api/acceptance/transactions/${parentId}`, undefined, {
        Authorization: `Bearer ${token}`,
      });
      if (!parent.ok) throw new Error('Paymob status lookup failed');
      const parentBody = asRecord(parent.body);
      return parentBody && text(parentBody.id) === parentId ? this.snapshot(parentBody) : null;
    }
    return this.snapshot(body);
  }

  async refund(request: RefundRequest): Promise<RefundResult> {
    const transactionId = request.providerTransactionId;
    if (!transactionId) return { status: 'failed', reason: 'The Paymob charge has no transaction id' };
    const response = await this.request('POST', '/api/acceptance/void_refund/refund', {
      transaction_id: transactionId,
      amount_cents: String(request.amountMinor),
    }, { Authorization: `Token ${this.env.PAYMOB_SECRET_KEY}` });
    if (!response.ok) {
      // An HTTP error alone does not establish that Paymob did not process the refund.
      throw new Error('Paymob refund outcome is unknown');
    }
    const body = asRecord(response.body);
    if (!body || bool(body.pending) || body.success === false) {
      throw new Error('Paymob refund outcome is unknown');
    }
    const refundRef = text(body.id);
    if (!refundRef) throw new Error('Paymob refund outcome is unknown');
    return { status: 'succeeded', providerRefundRef: refundRef };
  }

  private snapshot(obj: Json): ProviderPaymentSnapshot {
    const order = asRecord(obj.order);
    return {
      merchantReference: text(order?.merchant_order_id) ?? text(obj.merchant_order_id),
      providerOrderId: text(order?.id) ?? text(obj.order_id) ?? text(obj.order),
      transactionId: text(obj.id),
      amountMinor: minor(obj.amount_cents),
      currency: text(obj.currency) ?? '',
      success: bool(obj.success),
      pending: bool(obj.pending),
      isLive: obj.is_live === false || obj.is_live === 'false' ? false
        : bool(obj.is_live) ? true : null,
      isRefund: bool(obj.is_refund) || bool(obj.has_parent_transaction),
      refundedAmountMinor: Number.isFinite(minor(obj.refunded_amount_cents)) ? minor(obj.refunded_amount_cents) : 0,
    };
  }

  private async authToken(): Promise<string> {
    const response = await this.request('POST', '/api/auth/tokens', { api_key: this.env.PAYMOB_API_KEY });
    const token = text(asRecord(response.body)?.token);
    if (!response.ok || !token) throw new Error('Paymob auth token failed');
    return token;
  }

  private failed(intent: PaymentIntent, message: string): PaymentSession {
    return {
      provider: this.provider,
      sessionId: intent.merchantReference ?? intent.bookingId,
      status: 'failed',
      clientPayload: { message },
    };
  }

  private async request(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<{ ok: boolean; status: number; body: unknown }> {
    const base = (this.env.PAYMOB_BASE_URL ?? 'https://accept.paymob.com').replace(/\/$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        redirect: 'error',
      });
      const raw = await response.text();
      let parsed: unknown = null;
      if (raw) {
        try { parsed = JSON.parse(raw); } catch { parsed = null; }
      }
      return { ok: response.ok, status: response.status, body: parsed };
    } catch {
      throw new Error('Paymob request failed');
    } finally {
      clearTimeout(timer);
    }
  }
}
