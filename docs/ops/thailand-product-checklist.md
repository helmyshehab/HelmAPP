# Thailand product checklist (Bangkok + Phuket + combo)

Definition of done for the Cairo → Bangkok → Phuket → home traveler path.

## Phuket (single city)

- [x] Curated dining / activities / nightlife publish loop
- [x] Transfer matrix + airport (HKT)
- [x] Traveler proof (`ops-phuket-traveler-proof` / curated loop)
- [x] Flutter planner eligibility + preview reuse

## Bangkok (single city)

- [x] Planner scope unlock + areas + transfer matrix + BKK airport
- [x] Thin verified dining / activities / stays
- [x] Must Visit enrichment batch 1 (**12/12** published; Mahanakhon official day ticket)
- [x] Curated 64-venue research seed imported as pending / quality_hold (not traveler-visible)
- [x] Traveler proof (`ops-bangkok-traveler-proof.ts`)
- [x] Nightlife thin publish (Sky Bar by lebua)
- [x] Batch 2 curated enrichment pass (dining/nightlife/attractions from public sources)
- [x] Remaining researchable held rows published (cafés + nightlife); generics stay held by design

## Thailand combo

- [x] Forced Bangkok-then-Phuket overnight order
- [x] Domestic BKK→HKT schedule stop + synthetic domestic quote
- [x] Mock open-jaw CAI→BKK + HKT→CAI compose + OpenAPI `combo` field
- [x] Flutter exact dates gate for combo
- [x] Combo ops proof (`ops-thailand-combo-traveler-proof.ts`)
- [x] Durable planner stays (Sukhumvit + Patong) + combo unit tests
- [ ] Live open-jaw / domestic supplier quotes (future)

## UX (reuse; no new Discover chrome this pass)

- [x] Discover place browse/detail destination-agnostic
- [x] Admin path: lifecycle transitions for quality_hold → publish
- [ ] Design approval for Must Visit section chrome / curation filter chips

## Journey readiness (before expansion)

- [x] [`thailand-journey-readiness.md`](thailand-journey-readiness.md) — freeze further cities
- [x] Persona smoke (`ops-thailand-persona-smoke.ts`) — 6n / 2 pax / 120k EGP
- [x] Multi-city Build help-me-choose → Bangkok+Phuket
- [x] Live hotels path for Bangkok+Phuket (`destinationSlug` + mapping skeleton; SerpAPI tokens staging-only)
- [x] AI allowlist + [staging gate](thailand-ai-staging-gate.md) (kill switch off only after gate)
- [x] Edit + reprice (`estimateDelta` + remove-experience API + Flutter Phuket preview)
- [x] Combo checkout walkthrough green (`thailand_combo` → awaiting → confirmed); [Trip Mode gated](thailand-trip-mode-gate.md)
- [x] Expansion readiness ([expansion-readiness-gate.md](expansion-readiness-gate.md)) before next country

## Expansion readiness

- [x] [`destination-expansion-playbook.md`](destination-expansion-playbook.md)
- [x] [`thailand-pre-expansion-readiness.md`](thailand-pre-expansion-readiness.md)
- [x] Chiang Mai registry added (areas, CNX, transfer matrix, and planner scope)
- [ ] Next city inventory (Chiang Mai / Krabi) only after journey readiness stays green
- [x] Freeze: no Chiang Mai place publish until journey green
- [ ] Chiang Mai stay, dining or free visit, and traveler walkthrough after the freeze lifts
