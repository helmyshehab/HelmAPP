import { z } from 'zod';
import { PLANNER_TRANSFER_MATRIX_VERSION } from '../types';

const areaSlug = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const matrixSchema = z.record(areaSlug, z.record(areaSlug, z.number().int().positive().max(1440)));

export type PlannerTransferMatrix = Readonly<Record<string, Readonly<Record<string, number>>>>;

export function parsePhuketTransferMatrix(raw: string | undefined): PlannerTransferMatrix {
  if (!raw) return {};
  try {
    return matrixSchema.parse(JSON.parse(raw));
  } catch {
    throw new Error('PLANNER_PHUKET_TRANSFER_MINUTES_JSON must map area slugs to positive integer durations');
  }
}

export function lookupTransferMinutes(
  fromAreaSlug: string | null | undefined,
  toAreaSlug: string | null | undefined,
  matrix: PlannerTransferMatrix = {},
): { minutes: number | null; missing: boolean; version: string } {
  const from = fromAreaSlug && Object.hasOwn(matrix, fromAreaSlug) ? matrix[fromAreaSlug] : undefined;
  const minutes = from && toAreaSlug && Object.hasOwn(from, toAreaSlug) ? from[toAreaSlug] : undefined;
  return { minutes: minutes ?? null, missing: minutes == null, version: PLANNER_TRANSFER_MATRIX_VERSION };
}
