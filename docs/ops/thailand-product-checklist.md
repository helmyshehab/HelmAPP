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

## Expansion readiness

- [x] [`destination-expansion-playbook.md`](destination-expansion-playbook.md)
- [x] [`thailand-pre-expansion-readiness.md`](thailand-pre-expansion-readiness.md)
- [x] Next city clone started: Chiang Mai thin unlock (areas + CNX + matrix + scope; inventory TBD)
- [ ] Chiang Mai thin stay + dining/free visit publish + traveler proof
