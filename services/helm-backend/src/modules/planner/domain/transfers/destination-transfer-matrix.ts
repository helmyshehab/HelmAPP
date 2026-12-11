import { z } from 'zod';
import type { PlannerDestinationScope } from '../types';
import { BANGKOK_AREA_DRIVE_MINUTES, BANGKOK_TRANSFER_MATRIX_VERSION } from './bangkok-area-drive-minutes.v1';
import {
  CHIANG_MAI_AREA_DRIVE_MINUTES,
  CHIANG_MAI_TRANSFER_MATRIX_VERSION,
} from './chiang-mai-area-drive-minutes.v1';
import {
  parsePhuketTransferMatrix,
  type PlannerTransferMatrix,
} from './phuket-area-transfer-matrix.v1';
import { PLANNER_TRANSFER_MATRIX_VERSION } from '../types';

const areaSlug = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const matrixSchema = z.record(areaSlug, z.record(areaSlug, z.number().int().positive().max(1440)));

export function parseTransferMinutesJson(
  raw: string | undefined,
  envName: string,
): PlannerTransferMatrix | null {
  if (!raw) return null;
  try {
    return matrixSchema.parse(JSON.parse(raw));
  } catch {
    throw new Error(`${envName} must map area slugs to positive integer durations`);
  }
}

export type DestinationTransferEnv = {
  PLANNER_PHUKET_TRANSFER_MINUTES_JSON?: string;
  PLANNER_BANGKOK_TRANSFER_MINUTES_JSON?: string;
  PLANNER_CHIANG_MAI_TRANSFER_MINUTES_JSON?: string;
};

/**
 * Resolve the transfer matrix for a planner destination scope.
 * When adding a city: add `*-area-drive-minutes.v1.ts`, env override, and a branch here
 * (see docs/ops/destination-expansion-playbook.md).
 */
export function transferMatrixForDestination(
  scope: PlannerDestinationScope,
  env: DestinationTransferEnv,
): PlannerTransferMatrix {
  if (scope === 'bangkok') {
    return (
      parseTransferMinutesJson(
        env.PLANNER_BANGKOK_TRANSFER_MINUTES_JSON,
        'PLANNER_BANGKOK_TRANSFER_MINUTES_JSON',
      ) ?? BANGKOK_AREA_DRIVE_MINUTES
    );
  }
  if (scope === 'chiang-mai') {
    return (
      parseTransferMinutesJson(
        env.PLANNER_CHIANG_MAI_TRANSFER_MINUTES_JSON,
        'PLANNER_CHIANG_MAI_TRANSFER_MINUTES_JSON',
      ) ?? CHIANG_MAI_AREA_DRIVE_MINUTES
    );
  }
  return parsePhuketTransferMatrix(env.PLANNER_PHUKET_TRANSFER_MINUTES_JSON);
}

export function transferMatrixVersionFor(scope: PlannerDestinationScope): string {
  if (scope === 'bangkok') return BANGKOK_TRANSFER_MATRIX_VERSION;
  if (scope === 'chiang-mai') return CHIANG_MAI_TRANSFER_MATRIX_VERSION;
  return PLANNER_TRANSFER_MATRIX_VERSION;
}

export function buildDestinationTransferMatrices(
  env: DestinationTransferEnv,
): Record<PlannerDestinationScope, PlannerTransferMatrix> {
  return {
    phuket: transferMatrixForDestination('phuket', env),
    bangkok: transferMatrixForDestination('bangkok', env),
    'chiang-mai': transferMatrixForDestination('chiang-mai', env),
  };
}
