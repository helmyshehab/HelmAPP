# Helm حلم — Staff Excel/CSV catalog intake (Prompt 3)

Workbook contract headers (Inventory sheet / UTF-8 CSV):

```csv
inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key
```

Optional Sources sheet / companion CSV:

```csv
external_key,source_url,source_type,permission_reference,notes
```

## Rules

- Required to submit a row for review: `inventory_name`, `country`, `city_or_destination`.
- Do not invent translations, categories, or geography. Missing Arabic name / category / destination → `requires_review` until staff resolve on apply.
- `additional_source_urls` is pipe-delimited. Source URLs are stored and validated; they are not fetched in this phase.
- `reference_price` + `currency` are staff-provided intake evidence only. They never create or change pricing offers, rates, or estimates.
- Currency is required whenever `reference_price` is present and must exist in `pricing.currencies`.
- Exact `external_key` or approved `catalog.intake_identity_mappings` match first. Name + geography suggestions require staff review.
- Import-generated keys are stable across retries when no `external_key` is supplied.
- Dry-run may persist `catalog.import_runs` + intake batch/row history. Catalog writes happen only on apply.
- Apply is administrator / super-administrator only. Creates drafts via the existing catalog import writer. Matches are left alone by default; explicit changes use the provenance revision workflow.
- Formula cells, macros, `.xls`, and oversized/malformed files are rejected.

## Endpoints

| Method | Path | Roles |
|--------|------|-------|
| GET | `/v1/admin/catalog/intake/templates/csv` | staff |
| GET | `/v1/admin/catalog/intake/templates/xlsx` | staff |
| POST | `/v1/admin/catalog/intake/dry-run` | staff (multipart) |
| GET | `/v1/admin/catalog/intake/batches/{batchId}` | staff |
| POST | `/v1/admin/catalog/intake/batches/{batchId}/apply` | admin+ |

JSON import `POST /v1/admin/catalog/import` remains unchanged.

## Templates

- `docs/examples/catalog-intake-inventory.example.csv`
- `docs/examples/catalog-intake-sources.example.csv`
- Generated `.xlsx` via `GET .../templates/xlsx` (Inventory + Sources sheets)
