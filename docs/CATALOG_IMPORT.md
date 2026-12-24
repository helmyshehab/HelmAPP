# Helm حلم — Catalog JSON import (Step 5)

Canonical format version: `helm.catalog.import.v1`

Curated destination datasets (Bali, Thailand, etc.) import into the **same** catalog schema. There are no country-specific tables.

## Rules

- Validate before mutating (`dryRun: true`).
- Destinations and places require `externalKey` for deterministic deduplication.
- Destination `slug` conflicts with a different `externalKey` are rejected.
- Country codes and optional `citySlug` must resolve to existing `geo` rows.
- Category-specific blocks (`accommodation`, `dining`, …) must match the place `category` or the import is rejected.
- Existing records are **not** overwritten unless `updateIfExists: true`.
- Imports create entries as `draft` — never auto-verified or published.
- Apply is all-or-nothing: the whole payload runs in one transaction. If any row fails, nothing is written, the
  response has `rolledBack: true` with zero counts, and `errors[]` names every failing row (`places.2`, …).
- A valid payload may create a destination and import its places in the same request.
- Row error messages are actionable validation or identity reasons; database errors are reported generically and
  never include SQL or constraint details.
- Record provenance via `sources[]`.
- Do not invent ratings, prices, or verification claims.

## `updateIfExists` semantics

When `updateIfExists: true` and a matching `externalKey` exists:

| Field group | Behavior |
|-------------|----------|
| Required identity fields (`nameEn`, `nameAr`, `subcategory`, …) | Always replaced |
| Optional scalars (`shortDescription*`, `description*`, geo, contact, `priceLevel`, …) | **Omitted → keep existing.** Provided → replace. Never silently cleared by omission. |
| Category detail blocks (`accommodation`, `dining`, …) | **Omitted → keep existing detail row.** Provided → upsert that detail table only. |
| `tags` / `sources` | **Additive.** Omission does not remove existing tags or provenance links. Provided entries are linked/upserted. |
| `rating` | Omitted → keep. Provided → upsert that platform/observation row and refresh denormalized place rating columns. |

Conflicts:

- Duplicate `externalKey`, `slug`, or `id` **within the same payload** → validation failure.
- DB slug already owned by a **different** `externalKey` → rejected (no silent overwrite).
- Optional `id`: must be unused or belong to the row that owns the same `externalKey`. An `id` owned by a different
  `externalKey`, or an `externalKey` owned by a different `id`, is rejected. New rows are created with the supplied `id`.
- Dry-run applies the same identity rules as apply, so a preview without errors predicts the apply outcome.
- Existing row with same `externalKey` and `updateIfExists: false` → **skipped** (deterministic, no duplicate).

## Endpoint

`POST /v1/admin/catalog/import`

- Operators may dry-run.
- Administrators / super-administrators may apply (`dryRun: false`).

## Minimal example

```json
{
  "formatVersion": "helm.catalog.import.v1",
  "sourceLabel": "curated-bali-sample-v1",
  "destinations": [],
  "places": [
    {
      "externalKey": "bali:uluwatu:temple",
      "destinationSlug": "istanbul",
      "category": "attraction",
      "subcategory": "landmark",
      "slug": "sample-uluwatu-temple",
      "nameEn": "Sample Uluwatu Temple",
      "nameAr": "معبد أولوواتو (عينة)",
      "shortDescriptionEn": "Curated sample landmark — not live inventory.",
      "updateIfExists": false,
      "attraction": {
        "attractionType": "landmark",
        "typicalDurationMinutes": 90,
        "bookingRequired": false
      },
      "sources": [
        {
          "sourceType": "manual_research",
          "name": "Helm curated notes",
          "collectedAt": "2026-11-18"
        }
      ]
    }
  ]
}
```

See `docs/examples/catalog-import.sample.json` for a fuller fixture.
