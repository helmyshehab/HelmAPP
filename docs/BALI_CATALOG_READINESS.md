# Bali catalog readiness (Ubud, Canggu, Uluwatu, Seminyak)

Operator checklist for multi-area Bali catalog work. **Do not apply imports or publish without explicit approval.** Imports never auto-publish.

## Geo / currency prerequisites

| Asset | Local seed | Migration | Staging (2026-11-29 audit) |
|-------|------------|-----------|----------------------------|
| `pricing.currencies` → `IDR` | yes (after readiness) | `20261130120000_bootstrap_indonesia_idr.sql` | present |
| `geo.countries` → `ID` | yes (after readiness) | same | present |

No Bali parent destination, city rows, or place seeds are required for leaf destination imports (`countryCode: "ID"` on each payload).

## Dataset inventory (repo)

| Destination | Stays | Activities | Import payload | Validate |
|-------------|------:|-----------:|----------------|----------|
| Ubud | 10 | 4 | `data/imports/indonesia/ubud/ubud-curated-v1.json` | `pnpm dataset:ubud:validate` |
| Canggu | 10 | 4 | `data/imports/indonesia/canggu/canggu-curated-v1.json` | `pnpm dataset:canggu:validate` |
| Uluwatu | 10 | 3 | `data/imports/indonesia/uluwatu/uluwatu-curated-v1.json` | `pnpm dataset:uluwatu:validate` |
| Seminyak | 10 | 4 | `data/imports/indonesia/seminyak/seminyak-curated-v1.json` | `pnpm dataset:seminyak:validate` |

Each import is one destination + 30 places, lifecycle **draft** / needs verification. See per-area docs under `docs/*_DATASET_V1.md`.

## Staging coverage (audit snapshot)

| Destination | Present | Published places (thin) |
|-------------|---------|-------------------------|
| Ubud | yes (published destination) | 2 stays (`ubud-village-hotel`, `ubud-capella-ubud`), 1 restaurant (`ubud-moksa`), 1 attraction (`ubud-sacred-monkey-forest`); activities still draft |
| Canggu | **missing** | — |
| Uluwatu | **missing** | — |
| Seminyak | **missing** | — |

## Dry-run before apply

Use `POST /v1/admin/catalog/import` with `{ "dryRun": true, "payload": <file> }` and **`updateIfExists: false`** (payload default) so existing Ubud rows are skipped, not overwritten.

### Expected dry-run shape

| Destination | Expected creates (empty DB) | On current staging |
|-------------|----------------------------:|--------------------|
| Ubud | 1 destination + 30 places | Destination + existing place `externalKey`s → **skipped**; any missing place keys → create as draft |
| Canggu | 1 + 30 | All creates (destination absent) |
| Uluwatu | 1 + 30 | All creates |
| Seminyak | 1 + 30 | All creates |

Review the exact insert / skip / update summary in the dry-run response before any `dryRun: false` call. Administrators only may apply.

### Operator sequence (after approval)

1. Confirm `ID` / `IDR` (already true on staging; migration covers local/CI).
2. Dry-run each of the four JSON payloads; save the response summaries.
3. Apply one destination at a time with administrator approval.
4. Staff lifecycle: draft → pending_verification → verified → approved → **publish** (destination and places as needed).
5. Multi-stop traveler smoke later needs at least one published Ubud stay and one published Uluwatu stay. Canggu/Seminyak day-visit places may stay draft until deliberately published.

## Out of scope

- Staging catalog import/publish (traveler suggestions gate on published places only)
- Invented coordinates, hours, or confirmed accommodation rates
- Auto-publish or bulk lifecycle changes
- Shared staging apply without a separate approval

Traveler Explore interest matching and Suggested Route overnight bases only surface destinations/lodging that the public catalog API returns as published. Thin Ubud staging and missing Canggu/Uluwatu/Seminyak destinations limit live recommendations until imports are approved and published.
