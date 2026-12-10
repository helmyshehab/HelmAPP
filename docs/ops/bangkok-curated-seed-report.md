# Bangkok curated seed import report

Generated: 2026-12-10T12:14:59.598Z

## Totals

- Records processed: **64**
- Successfully transformed/imported: **64**
- Updated (last import): **28**
- Created (last import): **36**
- Rejected: **0**
- Auto-published: **false** (fail-closed)
- Published from curated seed: **0**

## Categories / types

```json
{
  "categories": {
    "must_visit": 36,
    "curated_experience": 18,
    "instagrammable_best_views": 10
  },
  "venueTypes": {
    "activity": 20,
    "restaurant": 16,
    "cafe": 10,
    "nightlife": 8,
    "rooftop": 10
  }
}
```

## Quality

```json
{
  "recordsPassingQualityScreening": 22,
  "recordsRequiringVerification": 42,
  "qualityHold": 7,
  "pendingReview": 57
}
```

## Missing fields

```json
{
  "missingRatings": 32,
  "missingPrices": 0,
  "missingUrls": 0,
  "missingCoordinates": 64,
  "missingOpeningHours": 64
}
```

## Remaining issues

- All 64 curated seed records lack verified lat/lng and opening hours
- Maps URLs are generated search URLs (not place-verified)
- Arabic names currently mirror English until editorial translation
- Thin verified Bangkok pilot inventory remains the only publishable traveler set until enrichment

## Admin path

Staff verify pins/hours/maps via existing admin catalog APIs, transition quality_hold → pending_verification → verified → approved → published when dining/activity/nightlife publish bars pass.

Machine-readable JSON: `data/imports/thailand/bangkok/curated-seed-section14-report.json`
