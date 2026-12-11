import type { PlannerTransferMatrix } from './phuket-area-transfer-matrix.v1';

/**
 * Planning drive minutes between Chiang Mai area centers (thin unlock).
 *
 * Sources documented 10 Dec 2026:
 * - Area pins: Wikipedia Chiang Mai city coords for Old City; Nimman pin
 *   18.79770,98.96760 from public place listings; Riverside / Wat Ket corridor
 *   near Charoenrat Rd ≈ 18.7880, 99.0045 (OSM/public maps).
 * - Durations: rounded midpoints of published CNX↔district taxi planning windows
 *   and short in-city hops (Nimman ↔ Old City ~2 km). Free-flow estimates only —
 *   not live traffic and not door-to-door venue times.
 *
 * Same-area edges stay 10 minutes (Phuket/Bangkok pad).
 */
export const CHIANG_MAI_AREA_DRIVE_MINUTES: PlannerTransferMatrix = {
  old_city: { old_city: 10, nimman: 12, riverside: 15 },
  nimman: { old_city: 12, nimman: 10, riverside: 20 },
  riverside: { old_city: 15, nimman: 20, riverside: 10 },
};

export const CHIANG_MAI_TRANSFER_MATRIX_VERSION = 'chiang-mai-area-transfer-matrix.v1';
