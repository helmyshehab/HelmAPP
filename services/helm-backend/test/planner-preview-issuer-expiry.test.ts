/**
 * Preview issuer must never mint a checkout credential for expired live evidence.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppEnv } from '../src/infrastructure/config/env.ts';
import { PlannerPreviewIssuerService } from '../src/modules/planner/application/planner-preview-issuer.service.ts';
import type { PlannerGenerateResponse } from '../src/modules/planner/domain/types.ts';

function planWithExpiry(expiresAt: string): PlannerGenerateResponse {
  return {
    outcome: 'validated_complete',
    destinationScope: 'phuket',
    datesEvaluated: ['2027-06-01'],
    selectedCheckIn: '2027-06-01',
    selectedCheckOut: '2027-06-07',
    nights: 6,
    selected: {
      destinationId: 'd',
      placeId: 'p',
      accommodationUnitId: 'u',
      experiences: [],
    },
    estimate: {
      totals: { groupTotalMinor: 10771130, currency: 'EGP' },
      completeness: { isComplete: true, hardBudgetEligible: true, missing: [] },
      quoteExpiresAt: expiresAt,
    },
    hardBudgetFit: true,
    supplierConfirmationRequired: true,
    limitations: [],
    blockingConstraints: [],
    versions: {
      templateVersion: 'phuket-single-base.v1',
      transferMatrixVersion: 'phuket-area-transfer-matrix.v1',
      scoringVersion: 'score-weights-30-25-20-15-10.v1',
    },
    aiProviderCalls: 0,
  };
}

test('attachReadyPreview refuses already-expired live quotes', async () => {
  let created = 0;
  const previews = {
    createReady: async () => {
      created += 1;
      return { kind: 'created', id: 'preview-1' };
    },
    failClaim: async () => undefined,
    completeClaim: async () => undefined,
  };
  const issuer = new PlannerPreviewIssuerService(
    previews as never,
    { PLANNER_PREVIEW_TTL_SECONDS: 1800 } as Pick<AppEnv, 'PLANNER_PREVIEW_TTL_SECONDS'>,
  );
  const issued = await issuer.attachReadyPreview({
    principal: {
      userId: '11111111-1111-4111-8111-111111111111',
      roles: ['customer'],
      rolesSource: 'database',
    },
    plan: planWithExpiry(new Date(Date.now() - 5_000).toISOString()),
    request: { destination: 'phuket', dateMode: 'exact', nights: 6, adults: 2 },
    inputFingerprint: 'fp-expired',
  });
  assert.equal(issued, null);
  assert.equal(created, 0);
});

test('attachReadyPreview issues token for current live quotes', async () => {
  let created = 0;
  const previews = {
    createReady: async () => {
      created += 1;
      return { kind: 'created', id: 'preview-2' };
    },
    failClaim: async () => undefined,
    completeClaim: async () => undefined,
  };
  const issuer = new PlannerPreviewIssuerService(
    previews as never,
    { PLANNER_PREVIEW_TTL_SECONDS: 1800 } as Pick<AppEnv, 'PLANNER_PREVIEW_TTL_SECONDS'>,
  );
  const issued = await issuer.attachReadyPreview({
    principal: {
      userId: '11111111-1111-4111-8111-111111111111',
      roles: ['customer'],
      rolesSource: 'database',
    },
    plan: planWithExpiry(new Date(Date.now() + 60_000).toISOString()),
    request: { destination: 'phuket', dateMode: 'exact', nights: 6, adults: 2 },
    inputFingerprint: 'fp-current',
  });
  assert.ok(issued?.previewToken && issued.previewToken.length >= 32);
  assert.equal(created, 1);
});
