import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { APP_ENV, type AppEnv } from '../../../infrastructure/config/env';
import type { AuthPrincipal } from '../../../infrastructure/ports/auth.port';
import type { PlannerGenerateRequest, PlannerGenerateResponse } from '../domain/types';
import { PlannerPreviewRepository } from '../infrastructure/planner-preview.repository';

export type IssuedPlannerPreview = {
  previewToken: string;
  previewExpiresAt: string;
};

/**
 * Owner-scoped expiring preview sessions shared by personalize and live generate.
 */
@Injectable()
export class PlannerPreviewIssuerService {
  constructor(
    @Inject(PlannerPreviewRepository) private readonly previews: PlannerPreviewRepository,
    @Inject(APP_ENV) private readonly env: Pick<AppEnv, 'PLANNER_PREVIEW_TTL_SECONDS'>,
  ) {}

  async attachReadyPreview(args: {
    principal: AuthPrincipal;
    clientRequestKey?: string;
    plan: PlannerGenerateResponse;
    request: PlannerGenerateRequest;
    inputFingerprint: string;
    mode?: string;
    planning?: Record<string, unknown> | null;
  }): Promise<IssuedPlannerPreview | null> {
    const { plan, principal, clientRequestKey } = args;
    if (plan.outcome === 'no_match' || !plan.selected) {
      if (clientRequestKey) {
        await this.previews.failClaim({
          userId: principal.userId,
          clientRequestKey,
        });
      }
      return null;
    }

    const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(
      Date.now() + this.env.PLANNER_PREVIEW_TTL_SECONDS * 1000,
    ).toISOString();

    // Cap preview TTL by live quote evidence expiry when present.
    // Never issue a checkout credential for already-expired live evidence.
    const quoteExpiresAt = plan.estimate && typeof plan.estimate === 'object'
      ? (plan.estimate as { quoteExpiresAt?: string | null }).quoteExpiresAt
      : null;
    const quoteMs = quoteExpiresAt ? Date.parse(quoteExpiresAt) : Number.NaN;
    if (Number.isFinite(quoteMs) && quoteMs <= Date.now()) {
      if (clientRequestKey) {
        await this.previews.failClaim({
          userId: principal.userId,
          clientRequestKey,
        });
      }
      return null;
    }
    const effectiveExpiresAt =
      Number.isFinite(quoteMs) && quoteMs < Date.parse(expiresAt)
        ? new Date(quoteMs).toISOString()
        : expiresAt;

    const payload = JSON.parse(JSON.stringify({
      plan,
      mode: args.mode ?? 'deterministic',
      planning: args.planning ?? null,
      request: args.request,
    })) as Record<string, unknown>;
    const result = await this.previews.createReady({
      userId: principal.userId,
      tokenHash,
      expiresAt: effectiveExpiresAt,
      clientRequestKey,
      requestFingerprint: args.inputFingerprint,
      payload,
    });

    if (result.kind === 'replay') {
      if (clientRequestKey) {
        await this.previews.completeClaim({
          userId: principal.userId,
          clientRequestKey,
          previewSessionId: result.row.id,
        });
      }
      return this.issueReplayToken(result.row.id, principal.userId);
    }

    if (clientRequestKey) {
      await this.previews.completeClaim({
        userId: principal.userId,
        clientRequestKey,
        previewSessionId: result.id,
      });
    }

    return { previewToken: token, previewExpiresAt: effectiveExpiresAt };
  }

  async issueReplayToken(
    previewId: string,
    userId: string,
  ): Promise<IssuedPlannerPreview> {
    const token = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(
      Date.now() + this.env.PLANNER_PREVIEW_TTL_SECONDS * 1000,
    ).toISOString();
    const issued = await this.previews.issueReplayToken({
      previewId,
      userId,
      tokenHash,
      expiresAt,
    });
    if (!issued) {
      throw AppException.notFound('Planner preview not found or expired');
    }
    return { previewToken: token, previewExpiresAt: issued.expiresAt };
  }
}
