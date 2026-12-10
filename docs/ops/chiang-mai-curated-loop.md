# Chiang Mai curated loop (thin unlock)

Clone of the Bangkok/Phuket destination unlock. **No traveler inventory published yet** — fail-closed until verified pins/hours clear the publish bars.

## Unlocked so far

- Planner scope `chiang-mai` (OpenAPI + Nest normalize + Flutter eligibility)
- Destination + traveler areas: `old_city`, `nimman`, `riverside`
- Airport: **CNX** via `destination-airports.ts`
- Transfer matrix: `chiang-mai-area-drive-minutes.v1.ts` (planning midpoints; optional `PLANNER_CHIANG_MAI_TRANSFER_MINUTES_JSON`)

## Not yet (do not invent)

- Thin verified dining / free attractions / nightlife
- Durable planner stay + airport transfer rates
- Traveler proof (`ops-chiang-mai-traveler-proof.ts`) — blocked until stay + at least one soft dining or free visit publishes
- Country combo involving Chiang Mai

## Local apply

```powershell
cd services/helm-backend
$envPath = "C:\Users\DELL\Desktop\HelmAPP\.env"
$line = (Select-String -Path $envPath -Pattern '^DATABASE_URL=' | Select-Object -First 1).Line
$env:DATABASE_URL = $line.Substring(13).Trim().Trim('"').Trim("'")
# Apply migrations via scripts/apply-migrations.sh or your local Supabase path
```

## Next inventory step

Research one Old City free temple (e.g. Wat Phra Singh) + one Nimman cafe from official/public hours, then add thin seeds under `data/imports/thailand/chiang-mai/` and publish scripts that fail closed.
