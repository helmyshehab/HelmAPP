# Destination expansion playbook

Clone this checklist when adding a city (or a second city in a country). Pattern proven on **Phuket** then **Bangkok**, with **Thailand combo** as the country product.

## Principles

- Thin verified inventory first; never invent pins, hours, prices, or ratings.
- Fail-closed publish bars (`dining` / `activity` / `nightlife`).
- Traveler APIs stay **published-only**.
- Destination-keyed registries (airports, transfer matrices) — extend maps, do not special-case UI for each city.
- Country combos are a separate product layer (see Thailand combo); generalize only after a second country needs the same shape.

## Ordered steps

1. **Destination unlock** — planner scope + OpenAPI + Flutter eligibility slug.
2. **Traveler areas migration** — `geo.areas` for planning centroids (`supabase/migrations/*_{city}_traveler_areas.sql`).
3. **Transfer matrix** — `*-area-drive-minutes.v1.ts` + wire in `destination-transfer-matrix.ts` (+ optional `PLANNER_*_TRANSFER_MINUTES_JSON`).
4. **Airport** — `destination-airports.ts` entry for the planner scope.
5. **Airport transfers** — planning rates migration / publish-stays script.
6. **Thin seeds** — dining / activities / stays under `data/imports/.../{city}/` with verified sources.
7. **Publish scripts** — `publish-{city}-*.ts` (auto-publish only when bar passes).
8. **Curated demo itinerary** — optional `demo-itinerary.v1.json` + publish script.
9. **Traveler proof** — `ops-{city}-traveler-proof.ts` + `docs/ops/{city}-curated-loop.md`.
10. **Enrichment batches** — optional Must Visit pins/hours (see Bangkok batch 1).
11. **Wholesale research seed** — transform → import as `pending_verification` / `quality_hold`; never auto-publish.
12. **Country combo (optional)** — forced overnight order, domestic leg, open-jaw mock, Flutter exact dates.

## File map (Thailand reference)

| Concern | Location |
|--------|----------|
| Scope types | `services/helm-backend/src/modules/planner/domain/types.ts`, `normalize.ts` |
| Airports | `destination-airports.ts` |
| Matrices | `domain/transfers/destination-transfer-matrix.ts`, `*-area-drive-minutes.v1.ts` |
| Seeds / writers | `catalog/domain/*-seed.ts`, `infrastructure/*-seed.writer.ts` |
| Lifecycle | `catalog/domain/lifecycle.ts` (`quality_hold` included) |
| Ops loops | `docs/ops/phuket-curated-loop.md`, `bangkok-curated-loop.md`, `chiang-mai-curated-loop.md`, `thailand-combo-loop.md` |
| Flutter | `phuket_planner_eligibility.dart`, `phuket_planner_request.dart`, `PhuketTripPreview` (reuse) |

## Definition of done (single city)

- [ ] Areas + matrix + airport wired
- [ ] Thin stays + dining or free visits published
- [ ] Traveler proof green (personalize + preview token)
- [ ] Phuket (or prior city) regression still green
- [ ] Ops loop doc committed

## Definition of done (country combo)

- [ ] Forced overnight order enforced
- [ ] Domestic transfer stop on schedule
- [ ] Mock open-jaw estimate legs + explicit limitations
- [ ] Flutter exact dates for combo
- [ ] Combo ops proof green
