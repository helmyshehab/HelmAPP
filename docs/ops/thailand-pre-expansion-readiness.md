# Thailand pre-expansion readiness

Gate before cloning the next city. Fail-closed: never invent pins, hours, prices, or ratings.

## Publish pass (verified only)

Re-run locally (requires `DATABASE_URL`):

```powershell
cd services/helm-backend
$env:DATABASE_URL = (Get-Content C:\Users\DELL\Desktop\HelmAPP\.env | Where-Object { $_ -like 'DATABASE_URL=*' }) -replace '^DATABASE_URL=',''
npx tsx scripts/publish-bangkok-dining.ts
npx tsx scripts/publish-bangkok-activities.ts
npx tsx scripts/enrich-bangkok-batch1.ts
npx tsx scripts/publish-bangkok-nightlife.ts
npx tsx scripts/publish-bangkok-nightlife.ts --seed curated
npx tsx scripts/publish-bangkok-stays.ts
npx tsx scripts/publish-phuket-planner-stay.ts
npx tsx scripts/publish-bangkok-curated-demo.ts
```

Proofs + unit coverage:

```powershell
npx tsx --test test/thailand-combo.test.ts
npx tsx scripts/ops-bangkok-traveler-proof.ts
npx tsx scripts/ops-thailand-combo-traveler-proof.ts
```

## What is published (traveler-visible)

| Bucket | Expected floor |
|--------|----------------|
| Bangkok thin dining | After You + Somboon + Thipsamai branches that clear the dining bar |
| Bangkok Must Visit activities | Batch 1 = **12/12** after Mahanakhon official day ticket |
| Bangkok thin nightlife | **Sky Bar by lebua** (verified hours + pin) |
| Bangkok planner stay | Sukhumvit planner stay + rates |
| Phuket planner stay | Patong planner stay + rates |
| Thailand combo | Mock open-jaw + domestic; explicit limitations |

## Batch 2 enrichment (2026-12-10)

```powershell
npx tsx scripts/enrich-bangkok-batch2.ts
```

Report: `data/imports/thailand/bangkok/enrichment-batch2-report.json`  
Also applies `supabase/migrations/20261211180000_quality_hold_lifecycle_transitions.sql`.

## What is still missing (do not invent)

### Held by design (generics — no fixed supplier venue)

Leave master-only / non-bookable until a concrete supplier venue + offer exists: cooking class, massage, dinner cruise, Ayutthaya / Maeklong day trips, and duplicate Grand Palace packaging rows without a distinct fixed venue.

### Batch 2 research pass complete (2026-12-10)

Talat Noi cafés (`recordoffee`, `sunset-coffee-roaster-talat-noi`, `the-summer-coffee-talat-noi`, `timo-and-tintin`, `aribica-specialty-coffee`) and nightlife leftovers (`subwerk`, `elsewhere`, `venti-bangkok`, `mustache-bangkok`, `the-speakeasy-rooftop-bar`, `bangkok-heightz`, `ojo-bangkok`) published after public pin/hours verification. Report: `enrichment-batch2-report.json` (**47** overlay rows published, **0** blocked).

### Pricing / commercial

- Live open-jaw / domestic airline quotes (still mock).
- Live hotel OTA rates (planner stays are labeled seed rates).
- Many attraction tickets still `unknown_price` incompleteness in estimates (honest; not blocking publish when free/paid offer exists).

### Product / UX (out of backend publish scope)

- Design approval for Must Visit Discover chrome / curation filter chips.
- Admin SPA polish for quality_hold → publish (API/lifecycle already supports transitions).

## Expansion unlock

Clone next city only when:

1. This doc’s publish + proof commands stay green.
2. `docs/ops/thailand-product-checklist.md` Thailand combo section stays checked.
3. Public catalog remains published-only (`catalog-integration` destinationSlug test).
4. Destination registries remain the only add path (`destination-airports.ts`, `destination-transfer-matrix.ts` + playbook).

### Chiang Mai thin unlock started (2026-12-10)

Scope `chiang-mai` + CNX + areas (`old_city`, `nimman`, `riverside`) + transfer matrix landed on `feat/chiang-mai-first-expansion`. Traveler inventory intentionally unpublished until verified thin seeds clear the publish bars — see [`chiang-mai-curated-loop.md`](chiang-mai-curated-loop.md).
