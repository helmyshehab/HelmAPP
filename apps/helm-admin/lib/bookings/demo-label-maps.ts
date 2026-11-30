/**
 * Frozen demo label maps for staff booking overview.
 *
 * Prefer labels embedded in the checkout snapshot / quote / service details.
 * These maps only resolve known demo IDs/slugs when a snapshot has no display
 * name — they are not live catalog lookups, so later catalog edits do not rewrite
 * historical booking overviews.
 */

/** Demo flight option labels (mirrors traveler demoFlightById). */
export const demoFlightLabels: Record<string, string> = {
  "economy-example": "Example economy round-trip",
  "flexible-example": "Example flexible round-trip",
  "thailand-economy-demo": "Thailand illustrative economy flight",
};

/** Property display names (mirrors backend stayPropertyNames). */
export const demoPropertyNames: Record<string, string> = {
  "ubud-swasti-eco-cottages": "Swasti Eco Cottages",
  "ubud-village-hotel": "Ubud Village Hotel",
  "ubud-adiwana-jembawan": "Adiwana Jembawan",
  "ubud-komaneka-bisma": "Komaneka at Bisma",
  "ubud-alila-ubud": "Alila Ubud",
  "ubud-capella-ubud": "Capella Ubud",
  "uluwatu-alila-villas": "Alila Villas Uluwatu",
};

/** Place / activity display names from the frozen Ubud + Bali demo catalogs. */
export const demoPlaceNames: Record<string, string> = {
  "ubud-sacred-monkey-forest": "Sacred Monkey Forest Sanctuary",
  "ubud-campuhan-ridge-walk": "Campuhan Ridge Walk",
  "ubud-tirta-empul": "Tirta Empul Temple",
  "ubud-mount-batur-sunrise-trek": "Mount Batur Sunrise Trek",
  "ubud-atv-quad-bike-adventure": "Ubud ATV Quad Bike Adventure",
  "ubud-ayung-river-rafting": "Ayung River White-Water Rafting",
  "ubud-balinese-cooking-class": "Balinese Cooking Class & Market Tour",
  "ubud-moksa": "Moksa Ubud",
  "ubud-hujan-locale": "Hujan Locale",
  "ubud-murnis-warung": "Murni’s Warung",
  "ubud-suka": "Suka Ubud",
  "ubud-watercress": "Watercress Ubud",
  "ubud-ivy-cafe": "Ivy Cafe",
  "ubud-donna": "Donna",
  "canggu-echo-beach": "Echo Beach",
  "seminyak-petitenget-beach": "Petitenget Beach",
  ...demoPropertyNames,
};

export function resolveDemoFlightLabel(flightId: string | null | undefined): string | null {
  if (!flightId) return null;
  return demoFlightLabels[flightId] ?? null;
}

export function resolveDemoPlaceName(slug: string | null | undefined): string | null {
  if (!slug) return null;
  return demoPlaceNames[slug] ?? null;
}

export function resolveDemoPropertyName(slug: string | null | undefined): string | null {
  if (!slug) return null;
  return demoPropertyNames[slug] ?? null;
}
