# Bali first draft batch (research only), March 2027

Draft research artifacts. Apply is not authorized, Bali stays unpublished, and exact-room stays stay off. Nothing here was written to a shared catalog. No SerpApi, supplier messages, reservations, or payments were used.

This batch reuses the saved 28-lead preview from `data/research/bali-import-preview-2027-03/` and the enrichment overlay from `data/research/bali-enrichment-2027-03/`.

- `draft-records.json`: eight enriched draft records, two per destination.
- `shortlist.md`: three properties with the clearest official booking routes. Theanna stays first for the manual booking pilot.
- `report.md` and `match-status.json`: match status and remaining blockers for all 28 leads.

The eight first-batch properties were checked against a staff read-only Bali identity export generated at `2026-12-25T20:45:31.568Z`. The private export stays outside Git.

Reviewed export snapshot: 4 destinations, 120 places, 0 identity mappings. Place addresses, coordinates, aliases, and booking URLs were empty. Findings apply only to that snapshot.

Identity review of the eight drafts:

- Reviewed: 8
- Existing draft match: 1 (The Samaya Seminyak, catalog ID `4d72525f-6567-4cd2-a4d5-2f3bb7a2ee1f`, external key `id:seminyak:the-samaya`, lifecycle `draft`). Reuse after staff review. The Samaya Ubud stays separate. No catalog identity link was created.
- No match in the reviewed export: 7. Catalog IDs stay blank for Theanna Villa and Spa Canggu, Hideaway Villas Bali Uluwatu, Mahi Mahi Villa & Suites, Ametis Villa, Komaneka at Tanggayuda, Adiwana Dara Ayu Villas, and Impiana Private Villas Seminyak.
- Ambiguous: 0
- Cleared for import: 0

Alila Villas Uluwatu keeps catalog ID `3c4fd516-6f0e-452d-a40c-c523ca0a0e58` and its prices. Villa Berawa stays unresolved. Villa M and Uluwatu Surf Villas stay on hold. The remaining 16 non-batch proposed drafts stay pending identity review.

Theanna separate draft-preparation files remain under `data/research/theanna-draft-preparation-2027-03/`. The checkout observation IDR 5,436,936 stays in `theanna-prebooking-handoff.md` as research. It is not a bookable rate or traveler total.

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
