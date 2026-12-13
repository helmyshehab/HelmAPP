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

## Live combo staging walkthrough

Set the local SerpApi key and map only published, named Bangkok and Phuket properties to their Google Hotels tokens. Run node --env-file=../../.env --import tsx scripts/ops-thailand-live-walkthrough.ts from services/helm-backend with a local planning database and the existing test customer. The walkthrough enables the live combo and hotel flags in its local process. It searches Cairo → Bangkok → Phuket → Cairo for two adults and an EGP 120,000 hard cap. It prepares mock checkout only when the complete estimate is inside budget.

The live combo is default-off. The route must have seller-verified checked baggage on all three legs, fresh whole-stay hotel quotes in both cities, four approved airport transfer rates and at least one feasible paid activity. Treat any missing component or over-budget result as a launch blocker for the tested inventory. The checked-in mock workflow remains available for regression tests.


## Manual mobile check on the local test backend

Load the existing local database environment file first and the Git-ignored SerpApi test file second. The test file enables the live Thailand planner and mock payment. Keep the test key on the backend. The mobile build needs the Phuket planner, personalization, live itinerary and booking checkout rollout flags enabled, with its API URL pointed at the local test backend.

Use Bangkok and Phuket, two adults, Cairo as the departure city, and exact Thailand dates from 16 to 22 March 2027. The mobile request splits that into three nights in Sukhumvit and three in Patong. Select food and nature and include flights, stays, transfers and activities. EGP 120,000 remains a valid hard-cap test and can be rejected when the live seller fares rise. Use EGP 150,000 to exercise the full current test checkout. The original direct backend fixture uses a separate two-night and four-night split.

The backend walkthrough equivalent from services/helm-backend uses the existing local base environment and then the test override.

    node --env-file=../../.env --env-file=../../.env.serpapi-test.local --import tsx scripts/ops-thailand-live-walkthrough.ts --mobile-route --budget-egp=150000

Check three priced legs with included checked baggage and local arrivals by 18:00, two stay prices, four transfer lines, at least one paid activity, the group total, and the mock checkout handoff. A faster option requires verified baggage and a duration of at most 18 hours on every leg, subject to the chosen budget and schedule. Generate a new preview if the displayed quote expires.


## Local AI recommendation pilot

Publish the museum into the local test catalog with the existing publisher and the --national-museum-pilot option. The admission is sourced to the Tourism Authority of Thailand. The booked price includes museum admission and airport transfers. The traveler sees rides around town in the separate personal spending estimate.

Set PLANNER_THAILAND_LOCAL_AI_MODEL to an installed Ollama model name, such as qwen2.5:1.5b, and set PLANNER_AI_KILL_SWITCH=false in the local backend only. Ollama must listen on 127.0.0.1:11434. The live walkthrough accepts --local-ai alongside --mobile-route and --budget-egp=120000. The test option enables the 18-hour limit on every leg and adds the museum to the bounded slate. The provider receives short labels, prices, and interests for already validated choices. The backend computes the explanation from the actual compared totals and uses deterministic selection if the model fails or proposes an invalid choice. The feature is disabled in production.

The live walkthrough still requires enough supplier search quota and fare-specific baggage evidence on every leg. A published carrier policy alone does not turn a diagnostic fare into a verified quote.


## Cairo baggage and the 20-hour limit

The live Thailand planner caps each leg at 22 hours including connections and uses an 18-hour limit for the faster upgrade. International flights allow one stop and domestic flights are nonstop, with a checked bag per adult on every flight. Thailand arrivals are by 18:00. Homebound arrivals can be later. Air Arabia seller quotes for G9 Cairo fares via Sharjah can use the airline's Cairo allowance when the seller has supplied no conflicting baggage terms.

For a fare checked directly on the Air Arabia booking screen, local operators can set `PLANNER_AIR_ARABIA_VERIFIED_ONE_WAY_FARES_JSON` to a JSON array. Each entry takes the Air Arabia HTTPS `sourceUrl`, UTC `observedAt`, `adults` set to 2, `currency` set to USD, `totalMinor` for both adults including the bags, the `fareName`, `checkedBagsPerAdult`, and the exact `flights` list. Each segment takes `from`, `to`, `flightNumber`, `departureLocal`, and `arrivalLocal`. Capture local times as YYYY-MM-DD HH:mm. The direct quote must match the live flight search, including both connecting segments, and is usable for up to ten minutes from observation.
