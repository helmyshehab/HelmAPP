# Thailand live commercial spine — spike report

Order of enablement for published Bangkok + Phuket inventory: **hotels → flights → transfers**.

## Current readiness (journey freeze)

| Layer | Flag / provider | Status | Traveler honesty |
|-------|-----------------|--------|------------------|
| Hotels | `HOTEL_LIVE_QUOTES_ENABLED` + SerpAPI mappings | Pilot exists for mapped Phuket/Bangkok stays; **default off** | Live lines use `live-hotel-*` keys; seed rates remain when flag off |
| Flights | `FLIGHT_PROVIDER=mock` only | Mock open-jaw CAI→BKK + HKT→CAI + synthetic domestic BKK→HKT | Limitations: `thailand_combo_open_jaw_mock`, `thailand_combo_domestic_synthetic` |
| Transfers | Planning matrices + synthetic all-in quotes | Drive-minute matrices for BKK/HKT areas; **no live supplier quote** | `missing_transfer_quote` / synthetic transfer line items |

## Spike decisions

1. **Hotels first** — enable live quotes only for published planner stays (Sukhumvit + Patong external keys) via `HOTEL_LIVE_QUOTE_MAPPINGS_JSON`. Base + upgrade candidates continue to use `replaceStay`.
2. **Flights second** — keep mock fallback labeled until a real open-jaw + domestic provider interface lands; do not claim liveBudgetVerified for combo while mock.
3. **Transfers last** — promote planning rates to supplier observation with explicit limitations; never invent minutes outside the matrix.

## Staging enable checklist

- [x] Persona smoke green (`ops-thailand-persona-smoke.ts`)
- [x] Hotel search accepts `destinationSlug` (bangkok | phuket) — no longer Phuket-only
- [x] Mapping skeleton script (`ops-thailand-hotel-live-mappings.ts`) for published external keys
- [ ] Fill SerpAPI exact name + property_token for Sukhumvit + Patong (staging secret)
- [ ] Mapping JSON covers only published place IDs
- [ ] `HOTEL_LIVE_QUOTES_ENABLED=true` in staging only
- [ ] Estimate responses mark `syntheticPricing` / `liveBudgetVerified` correctly
- [ ] Kill switch stays **on** until [AI staging gate](thailand-ai-staging-gate.md) passes


## Explicit non-goals this spike

- Live quotes for unpublished / quality_hold inventory
- Chiang Mai or Krabi commercial wiring
- Silent mock → live upgrades without honesty flags
