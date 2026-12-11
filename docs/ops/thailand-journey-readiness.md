# Thailand traveler journey readiness

Gate before expanding inventory beyond Bangkok + Phuket.

## Freeze rule

- Do **not** publish Chiang Mai (or Krabi / other) traveler places until this doc’s persona smoke and journey phases below stay green.
- Registry-only unlocks (airports, areas, matrices) may land; inventory must wait.
- Hold PR inventory work for Chiang Mai as registry-only ([#117](https://github.com/helmyshehab/HelmAPP/pull/117)).

## Persona merge gate

```powershell
cd services/helm-backend
# DATABASE_URL local only
npx tsx scripts/ops-thailand-persona-smoke.ts
```

Persona: **6 nights**, **2 adults**, **120_000 EGP** target, interests **food + nature**, Bangkok→Phuket combo, CAI open-jaw mock.

## Phase checklist

- [x] Freeze expansion (this doc)
- [x] Persona smoke script (`scripts/ops-thailand-persona-smoke.ts`)
- [x] Multi-city Build help-me-choose → Bangkok+Phuket recommendation
- [x] Live commercial spine for hotels ([thailand-live-commercial-spike.md](thailand-live-commercial-spike.md) + Bangkok `destinationSlug`)
- [x] AI published-ID allowlist + [staging gate](thailand-ai-staging-gate.md)
- [x] Draft mutation estimate delta + remove experience (API + Flutter Phuket preview)
- [x] Combo checkout walkthrough (`ops-thailand-combo-checkout-walkthrough.ts`) + [Trip Mode gate](thailand-trip-mode-gate.md)
- [x] Expansion readiness for next countries ([expansion-readiness-gate.md](expansion-readiness-gate.md))

## Flagship SKU

Optimize for Cairo → Bangkok → Phuket → home. Single-city remains supported; multi-city is the product story.
