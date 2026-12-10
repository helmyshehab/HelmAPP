# Phuket curated loop

Repeatable local ops before cloning the same slice to another city.

## Prerequisites

- Local Postgres (`DATABASE_URL` host `localhost` / `127.0.0.1`, typically port `54322`)
- Repo checked out with Phuket dining / activities / curated / Flutter dining on `main`
- Backend deps available under `services/helm-backend` (or a junction to an existing `node_modules`)

Load `DATABASE_URL` from your local Helm env (do not commit secrets):

```powershell
$envPath = "C:\Users\DELL\Desktop\HelmAPP\.env"
$line = (Select-String -Path $envPath -Pattern '^DATABASE_URL=' | Select-Object -First 1).Line
$env:DATABASE_URL = $line.Substring(13).Trim().Trim('"').Trim("'")
```

## 1. Seed and publish catalog

From `services/helm-backend`:

```powershell
npx tsx scripts/publish-phuket-dining.ts
npx tsx scripts/publish-phuket-activities.ts
npx tsx scripts/publish-phuket-nightlife.ts
npx tsx scripts/publish-phuket-curated-demo.ts
```

Optional status check:

```powershell
node scripts/ops-phuket-catalog-status.mjs
```

## 2. Traveler proof

Deterministic personalize against the local catalog (mock AI kill switch, mock stay seed if needed):

```powershell
npx tsx scripts/ops-phuket-traveler-proof.ts
```

Expect:

- curated list/get for `phuket-balanced-first-timer-3d`
- personalize `validated_complete` (or incomplete estimate with preview)
- soft dining meals + free visits present
- curated demo attached on the personalize response
- preview token issued

Transfer matrix for proof uses `PHUKET_AREA_DRIVE_MINUTES` (not the tiny `.env` stub).

## 3. Flutter dining smoke

```powershell
cd apps/helm_mobile
flutter test test/place_detail_test.dart test/destination_places_test.dart
```

Manual: Explore search or destination places browse → tap a restaurant/cafe → detail with hours/chips.

## 4. Ready to expand?

Only after this loop is green on a clean machine (or CI + local proof) without temporarily deactivating paid offers. Then copy the same seed → publish → proof → traveler UI slice to the next city.
