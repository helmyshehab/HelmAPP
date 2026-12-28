export type PaymentIntent = {
  bookingId: string;
  /** Legacy major-unit string for Ubud mock payloads. */
  amountEgp: string;
  /** Preferred integer minor units for Phuket checkout. */
  amountMinor?: number;
  currency: 'EGP';
  purpose?: 'deposit' | 'balance' | 'full';
  idempotencyKey?: string;
  /** Stable merchant reference sent to Paymob as special_reference. */
  merchantReference?: string;
  billing?: {
    firstName: string;
    lastName: string;
    email: string;
    phoneNumber: string;
  };
  /** Checkout offer expiry for a live Paymob intention. */
  expiresAt?: string;
  notificationUrl?: string;
  redirectionUrl?: string;
  /** Test seam: mock adapter fails when true. */
  simulateFailure?: boolean;
};

export type PaymentSession = {
  provider: string;
  sessionId: string;
  status: 'ready' | 'failed' | 'succeeded';
  clientPayload: Record<string, unknown>;
};

export type RefundRequest = {
  /** The same key always reaches the same provider refund. */
  idempotencyKey: string;
  bookingId: string;
  /** The provider session of the charge being refunded. */
  providerSessionId: string | null;
  /** Paymob transaction id. Mock charges leave this unset. */
  providerTransactionId?: string | null;
  merchantReference?: string | null;
  amountMinor: number;
  currency: string;
};

export type RefundResult =
  | { status: 'succeeded'; providerRefundRef: string }
  | { status: 'failed'; reason: string };

export type ProviderPaymentSnapshot = {
  merchantReference: string | null;
  providerOrderId: string | null;
  transactionId: string | null;
  amountMinor: number;
  currency: string;
  success: boolean;
  pending: boolean;
  isLive: boolean | null;
  isRefund: boolean;
  refundedAmountMinor: number;
};

/** Port for payment providers. Real vendors require Helmy approval. */
export interface PaymentPort {
  readonly provider?: string;
  createSession(intent: PaymentIntent): Promise<PaymentSession>;
  /** Confirm a mock/ready session. Real providers use webhooks. */
  confirmSession?(sessionId: string): Promise<PaymentSession>;
  /** Refunds a traveler. A thrown error means the outcome is unknown; retry with the same key. */
  refund?(request: RefundRequest): Promise<RefundResult>;
  /** Verifies a Paymob processed callback. Returns null when the HMAC does not match. */
  verifyProcessedCallback?(body: unknown, hmac: string): ProviderPaymentSnapshot | null;
  /** Looks up the latest Paymob transaction for a merchant reference or order id. */
  lookupPayment?(query: {
    merchantReference: string;
    providerOrderId: string | null;
  }): Promise<ProviderPaymentSnapshot | null>;
}

export const PAYMENT_PORT = Symbol('PAYMENT_PORT');
