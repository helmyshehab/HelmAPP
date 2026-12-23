import { Injectable } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import type {
  PaymentIntent, PaymentPort, PaymentSession, RefundRequest, RefundResult,
} from '../../ports/payment.port';

/** `lost_response` refunds, then throws as if the answer never arrived; `unreachable` throws without refunding. */
export type MockRefundOutcome = 'accept' | 'decline' | 'unreachable' | 'lost_response';

/**
 * MOCK payment adapter — local MVP without paid payment APIs.
 * Not for production. Enabling a real provider requires Helmy approval (BD-01).
 */
@Injectable()
export class MockPaymentAdapter implements PaymentPort {
  readonly provider = 'mock';
  private readonly sessions = new Map<string, PaymentSession>();
  /** Refunds by idempotency key; a repeated key returns the first answer. Test seams below. */
  readonly refunds = new Map<string, RefundResult & { amountMinor: number }>();
  readonly refundScript: MockRefundOutcome[] = [];
  readonly refundCalls: RefundRequest[] = [];

  async refund(request: RefundRequest): Promise<RefundResult> {
    this.refundCalls.push({ ...request });
    const earlier = this.refunds.get(request.idempotencyKey);
    if (earlier) {
      if (earlier.amountMinor !== request.amountMinor) throw new Error('MOCK: refund key reused for a different amount');
      const { amountMinor: _amountMinor, ...answer } = earlier;
      return answer;
    }
    const outcome = this.refundScript.shift() ?? 'accept';
    if (outcome === 'unreachable') throw new Error('MOCK: payment provider unreachable');
    const answer: RefundResult = outcome === 'decline'
      ? { status: 'failed', reason: 'MOCK: provider declined the refund' }
      : { status: 'succeeded', providerRefundRef: `MOCK-RF-${randomBytes(6).toString('hex')}` };
    this.refunds.set(request.idempotencyKey, { ...answer, amountMinor: request.amountMinor });
    if (outcome === 'lost_response') throw new Error('MOCK: refund answer lost');
    return answer;
  }

  async createSession(intent: PaymentIntent): Promise<PaymentSession> {
    const sessionId = `mock_${randomUUID().replace(/-/g, '')}`;
    if (intent.simulateFailure) {
      const failed: PaymentSession = {
        provider: 'mock',
        sessionId,
        status: 'failed',
        clientPayload: {
          mock: true,
          bookingId: intent.bookingId,
          amountEgp: intent.amountEgp,
          amountMinor: intent.amountMinor ?? null,
          currency: intent.currency,
          purpose: intent.purpose ?? null,
          message: 'MOCK: simulated payment failure — no charge',
        },
      };
      this.sessions.set(sessionId, failed);
      return failed;
    }
    const session: PaymentSession = {
      provider: 'mock',
      sessionId,
      status: 'ready',
      clientPayload: {
        mock: true,
        bookingId: intent.bookingId,
        amountEgp: intent.amountEgp,
        amountMinor: intent.amountMinor ?? null,
        currency: intent.currency,
        purpose: intent.purpose ?? null,
        message: 'MOCK: no real charge performed',
      },
    };
    this.sessions.set(sessionId, session);
    return session;
  }

  async confirmSession(sessionId: string): Promise<PaymentSession> {
    const existing = this.sessions.get(sessionId);
    if (!existing) {
      return {
        provider: 'mock',
        sessionId,
        status: 'failed',
        clientPayload: { mock: true, message: 'MOCK: unknown session' },
      };
    }
    if (existing.status === 'failed') return existing;
    if (existing.status === 'succeeded') return existing;
    const confirmed: PaymentSession = {
      ...existing,
      status: 'succeeded',
      clientPayload: {
        ...existing.clientPayload,
        confirmed: true,
        message: 'MOCK: payment confirmed — no real charge',
      },
    };
    this.sessions.set(sessionId, confirmed);
    return confirmed;
  }
}
