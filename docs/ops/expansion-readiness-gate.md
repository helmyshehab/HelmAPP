# Expansion readiness gate (20+ countries)

Do not open the next country’s traveler inventory until this gate is green for the current flagship loop.

## Current flagship

Cairo → Bangkok → Phuket → home (`feat/thailand-journey-readiness`).

## Hard gates

1. **Persona smoke** — `npx tsx scripts/ops-thailand-persona-smoke.ts`
2. **Hotel live path** — Bangkok + Phuket destination-scoped search; mappings only for published planner stays (`ops-thailand-hotel-live-mappings.ts`)
3. **AI allowlist** — `test/thailand-ai-allowlist.test.ts` + [staging gate](thailand-ai-staging-gate.md)
4. **Edit + reprice** — remove-experience + estimate delta on traveler Phuket planner preview
5. **Combo checkout** — `ops-thailand-combo-checkout-walkthrough.ts` (`thailand_combo` → awaiting_operations → confirmed)
6. **Trip Mode** — locked until `fulfillmentStatus=confirmed` ([gate](thailand-trip-mode-gate.md))
7. **Chiang Mai / next city** — registry-only until above stay green ([hold](chiang-mai-inventory-hold.md))

## Professional scale rules

- One expansion playbook ([destination-expansion-playbook.md](destination-expansion-playbook.md)).
- Fail-closed catalog + commercial honesty labels at every layer.
- Prefer destination-keyed maps over country-specific product forks.
- AI is a shortlist chooser, never a catalog writer.
