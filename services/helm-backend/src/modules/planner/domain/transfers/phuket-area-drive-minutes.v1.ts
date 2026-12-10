import type { PlannerTransferMatrix } from './phuket-area-transfer-matrix.v1';

/**
 * Driving minutes between Phuket area centers.
 * Retrieved 10 Dec 2026 from the OSRM driving table on the OpenStreetMap road network.
 * Each duration is the routed seconds, rounded up to the next minute.
 * This is a free-flow road estimate, not a live traffic time and not a door-to-door venue time.
 * Patong's area row has no pin, so its point is the OpenStreetMap Patong subdistrict
 * relation 14018809 at 7.899417, 98.308718.
 * A drive from an area center to itself is 0, so every same-area edge stays 10 minutes,
 * the pad already used for Patong.
 */
export const PHUKET_AREA_DRIVE_MINUTES: PlannerTransferMatrix = {
  chalong: { chalong: 10, 'choeng-thale': 35, karon: 13, kata: 14, 'kata-noi': 16, kathu: 18, 'mai-khao': 47, paklok: 37, patong: 21, 'phuket-town': 13, 'rang-hill': 15, rassada: 18, rawai: 13, wichit: 12 },
  'choeng-thale': { chalong: 36, 'choeng-thale': 10, karon: 36, kata: 36, 'kata-noi': 39, kathu: 34, 'mai-khao': 30, paklok: 28, patong: 24, 'phuket-town': 29, 'rang-hill': 30, rassada: 28, rawai: 43, wichit: 36 },
  karon: { chalong: 13, 'choeng-thale': 35, karon: 10, kata: 4, 'kata-noi': 6, kathu: 25, 'mai-khao': 55, paklok: 44, patong: 15, 'phuket-town': 19, 'rang-hill': 21, rassada: 24, rawai: 10, wichit: 17 },
  kata: { chalong: 14, 'choeng-thale': 35, karon: 4, kata: 10, 'kata-noi': 5, kathu: 26, 'mai-khao': 57, paklok: 46, patong: 16, 'phuket-town': 20, 'rang-hill': 23, rassada: 26, rawai: 10, wichit: 18 },
  'kata-noi': { chalong: 16, 'choeng-thale': 38, karon: 6, kata: 6, 'kata-noi': 10, kathu: 28, 'mai-khao': 58, paklok: 48, patong: 18, 'phuket-town': 22, 'rang-hill': 24, rassada: 27, rawai: 10, wichit: 20 },
  kathu: { chalong: 18, 'choeng-thale': 34, karon: 25, kata: 26, 'kata-noi': 29, kathu: 10, 'mai-khao': 46, paklok: 35, patong: 13, 'phuket-town': 13, 'rang-hill': 14, rassada: 17, rawai: 27, wichit: 17 },
  'mai-khao': { chalong: 54, 'choeng-thale': 34, karon: 61, kata: 62, 'kata-noi': 64, kathu: 53, 'mai-khao': 10, paklok: 31, patong: 50, 'phuket-town': 47, 'rang-hill': 48, rassada: 46, rawai: 63, wichit: 54 },
  paklok: { chalong: 37, 'choeng-thale': 27, karon: 45, kata: 47, 'kata-noi': 49, kathu: 36, 'mai-khao': 32, paklok: 10, patong: 37, 'phuket-town': 30, 'rang-hill': 31, rassada: 29, rawai: 46, wichit: 36 },
  patong: { chalong: 21, 'choeng-thale': 24, karon: 15, kata: 16, 'kata-noi': 18, kathu: 13, 'mai-khao': 46, paklok: 35, patong: 10, 'phuket-town': 16, 'rang-hill': 16, rassada: 19, rawai: 23, wichit: 20 },
  'phuket-town': { chalong: 13, 'choeng-thale': 28, karon: 18, kata: 20, 'kata-noi': 22, kathu: 13, 'mai-khao': 40, paklok: 29, patong: 16, 'phuket-town': 10, 'rang-hill': 6, rassada: 6, rawai: 19, wichit: 8 },
  'rang-hill': { chalong: 14, 'choeng-thale': 29, karon: 21, kata: 22, 'kata-noi': 24, kathu: 14, 'mai-khao': 40, paklok: 30, patong: 16, 'phuket-town': 5, 'rang-hill': 10, rassada: 10, rawai: 21, wichit: 11 },
  rassada: { chalong: 17, 'choeng-thale': 27, karon: 24, kata: 26, 'kata-noi': 27, kathu: 17, 'mai-khao': 39, paklok: 28, patong: 20, 'phuket-town': 7, 'rang-hill': 10, rassada: 10, rawai: 25, wichit: 14 },
  rawai: { chalong: 12, 'choeng-thale': 42, karon: 11, kata: 10, 'kata-noi': 10, kathu: 25, 'mai-khao': 54, paklok: 44, patong: 23, 'phuket-town': 18, 'rang-hill': 21, rassada: 23, rawai: 10, wichit: 16 },
  wichit: { chalong: 11, 'choeng-thale': 33, karon: 16, kata: 18, 'kata-noi': 20, kathu: 16, 'mai-khao': 45, paklok: 35, patong: 20, 'phuket-town': 8, 'rang-hill': 10, rassada: 13, rawai: 17, wichit: 10 },
};
