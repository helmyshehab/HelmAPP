export type PaymentIntent = {
  bookingId: string;
  /** Legacy major-unit string for Ubud mock payloads. */
  amountEgp: string;
  /** Preferred integer minor units for Phuket checkout. */
  amountMinor?: number;
  currency: 'EGP';
  purpose?: 'deposit' | 'balance' | 'full';
  idempotencyKey?: string;
  /** Test seam: mock adapter fails when true. */
  simulateFailure?: boolean;
};

export type PaymentSession = {
  provider: string;
  sessionId: string;
  status: 'ready' | 'failed' | 'succeeded';
  clientPayload: Record<string, unknown>;
};

/** Port for payment providers. Real vendors require Helmy approval. */
export interface PaymentPort {
  createSession(intent: PaymentIntent): Promise<PaymentSession>;
  /** Confirm a mock/ready session. Real providers use webhooks. */
  confirmSession?(sessionId: string): Promise<PaymentSession>;
}

export const PAYMENT_PORT = Symbol('PAYMENT_PORT');
