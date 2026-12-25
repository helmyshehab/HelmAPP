# Bali first draft batch (research only), March 2027

Draft research artifacts. Apply is not authorized, Bali stays unpublished, and exact-room stays stay off. Nothing here was written to a shared catalog. No SerpApi, supplier messages, reservations, or payments were used.

This batch reuses the saved 28-lead preview from `data/research/bali-import-preview-2027-03/` and the enrichment overlay from `data/research/bali-enrichment-2027-03/`.

- `draft-records.json`: eight enriched draft records, two per destination.
- `shortlist.md`: three properties with the clearest official booking routes.
- `report.md` and `match-status.json`: match status and remaining blockers for all 28 leads.

Identity clearance stays pending until an authorized read-only export of published and unpublished records is available. Alila Villas Uluwatu keeps catalog ID `3c4fd516-6f0e-452d-a40c-c523ca0a0e58`. Villa Berawa stays unresolved. Villa M and Uluwatu Surf Villas stay on hold.

Public prices in the destination ledgers remain research evidence. They are not offers, rate versions, or traveler totals.

## Recheck the saved preview

```powershell
docker run -d --name helm-qa-bali-preview -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55539:5432 postgres:15.14
$env:HELM_EXPANSION_IDENTITY_DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:55539/helm_qa_bali_preview"
# from services/helm-backend
node --import tsx scripts/bali-pilot-import-preview-fixture.ts $env:HELM_EXPANSION_IDENTITY_DATABASE_URL
node --import tsx scripts/bali-pilot-import-preview.ts --check
node --import tsx scripts/bali-pilot-import-preview.ts --check --enrichment ../../data/research/bali-enrichment-2027-03/enrichment.json ../../data/research/bali-enrichment-2027-03/preview
```

The preview is read-only. `--check` writes nothing and fails if catalog or pricing tables change.

## Verification on 2026-12-25

Disposable Postgres `helm-qa-bali-preview` on `127.0.0.1:55539`, database `helm_qa_bali_preview`. Shared catalog was not used.

- Baseline `--check`: pass. 28 leads, 1 link, 24 proposed drafts, 3 blocked, 0 applicable. Tables changed: none. Alila ID and fixture manual rate unchanged.
- Enrichment `--check`: pass. Same counts. Tables changed: none.
- `test/bali-pilot-import-preview.integration.test.ts`: 4 passed, 0 skipped.
- Eight candidate draft rows against `helm.catalog.import.v1`: 8 valid. Cleared for import: 0.
