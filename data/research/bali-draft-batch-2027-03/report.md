# Bali first draft batch — match status and blockers

Research only. Apply is not authorized. Bali stays unpublished. Exact-room stays stay off. No shared catalog was read or written. No authorized read-only export of published and unpublished records was found under `data/`, so identity clearance for the 27 non-Alila leads stays pending.

## Counts

- Leads reviewed: 28
- Drafts prepared in this batch: 8
- Drafts cleared for import: 0
- Linked existing property: 1 (Alila Villas Uluwatu)
- Held or unresolved: 3 (Villa Berawa, Villa M Bali, Uluwatu Surf Villas)

## Preserved identities and holds

| Property | Status | What is preserved |
|---|---|---|
| Alila Villas Uluwatu | Linked | Catalog ID `3c4fd516-6f0e-452d-a40c-c523ca0a0e58`, external key `id:uluwatu:alila-villas`, approved fields, and prices. No update proposed. |
| Villa Berawa | Unresolved | Seed name still matches two different properties. Both candidates stay separate. No draft create. |
| Villa M Bali (Umalas) | Held | Browse-region decision still pending. No draft create. |
| Uluwatu Surf Villas | Held | Unit-count conflict 37 vs 36, and named units must nest under one property. Official-only location evidence does not lift the hold. |

## First draft batch

Up to two leads per destination, chosen for a keep verdict, recorded address and coordinates where available, and a booking route the traveler can open. Editorial Arabic names are carried with `editorial_draft` review status. Hideaway and Theanna stay flagged for pronunciation review. Conflicting or missing fields stay open.

| Property | Destination | Match | Arabic name | Location | Remaining blockers |
|---|---|---|---|---|---|
| Hideaway Villas Bali Uluwatu | Uluwatu | Pending | هايدواي فيلاز بالي أولواتو (pronunciation review) | Address and pin in ledger | Catalog match; unpublished match; HELM geo check; Arabic review; fee split and promotion windows |
| Mahi Mahi Villa Suites | Uluwatu | Pending | ماهي ماهي فيلا سويتس | Booking.com address carried; official street address missing; pin corroborated | Operator street address; catalog match; unpublished match; no official engine |
| Ametis Villa | Canggu | Pending | أميتيس فيلا | Address and pin in ledger | Catalog match; unpublished match; member-rate eligibility |
| Theanna Villa and Spa | Canggu | Pending | ثيانا فيلا آند سبا (pronunciation review) | Address and pin in ledger | Catalog match; unpublished match; villa count 29 vs 35; Aine area conflict |
| Komaneka at Tanggayuda | Ubud | Pending | كومانيكا آت تانغايودا | Address and pin in ledger | Catalog match excluding other Komaneka resorts; unpublished match; sibling selection on the brand site |
| Adiwana Dara Ayu Villas | Ubud | Pending | أديوانا دارا أيو فيلاز | Address and pin in ledger | Catalog match excluding Adiwana Bisma; unpublished match; member price and cancellation wording |
| The Samaya Seminyak Bali | Seminyak | Pending | ذا سامايا سيمينياك بالي | Address and pin in ledger | Catalog match excluding Samaya Ubud; unpublished match; engine code idbal27608; unit section and pool not stated on the rate list |
| Impiana Private Villas Seminyak | Seminyak | Pending | إمبيانا برايفت فيلاز سيمينياك | Address in ledger; coordinates left blank (conflicted) | Coordinates of the main and sunset sections; former-name check; catalog match; unpublished match |

All eight candidate rows passed `helm.catalog.import.v1` in memory. Passing the schema is not import clearance. Baseline and enrichment `--check` both passed on disposable Postgres with no catalog or pricing table changes.

## Other leads, not in this batch

| Property | Preview outcome | Match status | Why not in this batch |
|---|---|---|---|
| Karma Kandara | Proposed draft | Pending | No public booking route listed Kandara |
| Radisson Blu Bali Uluwatu | Proposed draft | Pending | Booking.com unavailable for the dates; official widget not reached |
| PinkCoco Uluwatu | Proposed draft | Pending | Coordinates missing; dated total only in EGP |
| The Bali Dream Villa Resort | Proposed draft | Pending | Locality is Pererenan; not a keep verdict |
| FRii Bali Echo Beach | Proposed draft | Pending | Hotel alternative; later pass needed |
| Eastin Ashta Resort Canggu | Proposed draft | Pending | Coordinates conflicted and left blank |
| Hanging Gardens of Bali | Proposed draft | Pending | Pin inconclusive; street address incomplete |
| The Samaya Ubud Bali | Proposed draft | Pending | Coordinates missing; engine-code trap with Seminyak |
| Ubud Padi Villas | Proposed draft | Pending | Address conflict; leave address blank |
| Alaya Resort Ubud | Proposed draft | Pending | Coordinates missing |
| Adiwana Bisma | Proposed draft | Pending | Street number and pin need the official-only review already recorded |
| DISINI Luxury Spa Villas | Proposed draft | Pending | Address conflict; leave address blank |
| The Wolas Villas | Proposed draft | Pending | Coordinates official-only; not a keep verdict |
| Pradha Villas Seminyak | Proposed draft | Pending | Unit lock-off ambiguity |
| Alila Seminyak | Proposed draft | Pending | Coordinates missing; address conflicted and left blank |
| IZE Seminyak | Proposed draft | Pending | Hotel alternative; same brand runs IZE Canggu |

Full per-lead match rows: `match-status.json`. Draft records: `draft-records.json`. Manual booking notes: `shortlist.md`.
