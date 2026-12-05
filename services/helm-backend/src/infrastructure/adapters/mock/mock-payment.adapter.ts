import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PaymentIntent, PaymentPort, PaymentSession } from '../../ports/payment.port';

/**
 * MOCK payment adapter — local MVP without paid payment APIs.
 * Not for production. Enabling a real provider requires Helmy approval (BD-01).
 */
@Injectable()
export class MockPaymentAdapter implements PaymentPort {
  private readonly sessions = new Map<string, PaymentSession>();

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
