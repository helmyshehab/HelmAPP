# Bangkok curated loop

Thin Bangkok pilot cloned from the Phuket curated loop. Do **not** publish `bangkok-curated-v1` wholesale (null pins/hours).

## Prerequisites

- Local Postgres (`DATABASE_URL` host `localhost` / `127.0.0.1`, typically port `54322`)
- Repo with Bangkok planner unlock + thin seeds on this branch
- Backend deps available under `services/helm-backend`

Load `DATABASE_URL` from your local Helm env (do not commit secrets):

```powershell
$envPath = "C:\Users\DELL\Desktop\HelmAPP\.env"
$line = (Select-String -Path $envPath -Pattern '^DATABASE_URL=' | Select-Object -First 1).Line
$env:DATABASE_URL = $line.Substring(13).Trim().Trim('"').Trim("'")
```

## Default product choices

- Overnight base: **Sukhumvit** (mock stay for proof)
- Day areas: `sukhumvit`, `silom`, `rattanakosin`, `riverside`
- Transfer matrix: in-code `BANGKOK_AREA_DRIVE_MINUTES` (OSRM 10 Dec 2026), optional override via `PLANNER_BANGKOK_TRANSFER_MINUTES_JSON`
- Airport transfer pricing may soft-limit until Bangkok rates exist

## 1. Seed and publish catalog

From `services/helm-backend`:

```powershell
npx tsx scripts/publish-bangkok-dining.ts
npx tsx scripts/publish-bangkok-activities.ts
npx tsx scripts/publish-bangkok-stays.ts
npx tsx scripts/publish-bangkok-curated-demo.ts
```

`publish-bangkok-stays.ts` also applies BKK flight-search route + Sukhumvit/Silom airport transfer planning rates.

Nightlife is intentionally skipped in this thin pilot until a venue clears the publish bar.

## 1a. Must Visit enrichment batch 1

Verify pins/hours from public sources, then publish only venues that clear the activity publish bar:

```powershell
npx tsx scripts/generate-bangkok-enrichment-batch1.ts
npx tsx scripts/enrich-bangkok-batch1.ts
```

Expect **12/12** published (Mahanakhon adult day ticket from official King Power page). Report: `data/imports/thailand/bangkok/enrichment-batch1-report.json`.

## 1b. Curated research seed (64 venues) — import only, no auto-publish

The attached research file lives at `data/imports/thailand/bangkok/helm_bangkok_seed.v1.json`.
It has **null pins/hours** and generated maps search URLs. Import lands as
`pending_verification` or `quality_hold`. Traveler APIs stay **published-only**.

```powershell
# Transform research JSON → helm.*.seed.v1 (idempotent file rewrite)
npx tsx scripts/transform-bangkok-curated-seed.ts --input "C:\Users\DELL\Desktop\helm_bangkok_seed.json"

# Import into catalog (requires DATABASE_URL). Does NOT publish.
npx tsx scripts/import-bangkok-curated-seed.ts

# Thin verified nightlife (Sky Bar by lebua), then curated walk (expect curated mostly held)
npx tsx scripts/publish-bangkok-nightlife.ts
npx tsx scripts/publish-bangkok-nightlife.ts --seed curated

# §14 report artifacts
npx tsx scripts/report-bangkok-curated-seed.ts
```

Artifacts:

- `data/imports/thailand/bangkok/curated-dining-seed.v1.json`
- `data/imports/thailand/bangkok/curated-activities-seed.v1.json`
- `data/imports/thailand/bangkok/curated-nightlife-seed.v1.json`
- `data/imports/thailand/bangkok/curated-seed-import-report.json`
- `docs/ops/bangkok-curated-seed-report.md`

Staff clear holds via existing admin:

`POST /v1/admin/catalog/places/{id}/transition`  
`quality_hold` → `pending_verification` → `verified` → `approved` → `published`  
only when the type publish bar passes (pin, hours, sources).

Thin verified seeds above remain the only publishable traveler inventory until enrichment.

## 2. Traveler proof

```powershell
npx tsx scripts/ops-bangkok-traveler-proof.ts
```

Expect:

- curated list/get for `bangkok-balanced-first-timer-3d`
- personalize with `destination: bangkok` and `destinationScope: bangkok`
- soft dining meals + free visits (Lumphini) present
- curated demo attached on the personalize response
- preview token issued

## 3. Flutter / Discover check

Thailand group already lists `bangkok` in `destination_group.dart` with plannable membership. Dining detail is destination-agnostic via place slug.

Only patch Flutter if personalize from the app cannot select Bangkok after the planner unlock.

## 4. Phuket regression

Keep the Phuket loop green (`docs/ops/phuket-curated-loop.md`). Bangkok must not empty or overwrite `PLANNER_PHUKET_TRANSFER_MINUTES_JSON`.
