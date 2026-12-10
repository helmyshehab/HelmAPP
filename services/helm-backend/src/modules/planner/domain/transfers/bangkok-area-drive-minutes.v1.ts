import type { PlannerTransferMatrix } from './phuket-area-transfer-matrix.v1';

/**
 * Driving minutes between Bangkok area centers used by the planner pilot.
 * Retrieved 10 Dec 2026 from the OSRM driving table on the OpenStreetMap road network.
 * Each duration is the routed seconds, rounded up to the next minute.
 * This is a free-flow road estimate, not a live traffic time and not a door-to-door venue time.
 *
 * Area center pins (planning centroids, not venue pins):
 * - sukhumvit: near Asok / Terminal 21 — 13.737260, 100.560350
 * - silom: near Sala Daeng / Surawong — 13.726650, 100.532400
 * - rattanakosin: near Grand Palace / Sanam Luang — 13.749990, 100.491400
 * - riverside: near Iconsiam / Charoen Nakhon — 13.726550, 100.510000
 *
 * A drive from an area center to itself is 0, so every same-area edge stays 10 minutes,
 * matching the Phuket pad already used for Patong.
 */
export const BANGKOK_AREA_DRIVE_MINUTES: PlannerTransferMatrix = {
  sukhumvit: { sukhumvit: 10, silom: 8, rattanakosin: 16, riverside: 15 },
  silom: { sukhumvit: 11, silom: 10, rattanakosin: 13, riverside: 9 },
  rattanakosin: { sukhumvit: 17, silom: 13, rattanakosin: 10, riverside: 10 },
  riverside: { sukhumvit: 16, silom: 11, rattanakosin: 10, riverside: 10 },
};

export const BANGKOK_TRANSFER_MATRIX_VERSION = 'bangkok-area-transfer-matrix.v1';
