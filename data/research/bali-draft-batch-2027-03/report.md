# Bali first draft batch — match status and blockers

Research only. Apply is not authorized. Bali stays unpublished. Exact-room stays stay off. No shared catalog was written. The eight first-batch properties were checked against a private staff read-only export generated at `2026-12-25T20:45:31.568Z`. That export stays outside Git.

Reviewed export: 4 destinations, 120 places, 0 identity mappings. Place addresses, coordinates, aliases, and booking URLs were empty. Findings apply only to that snapshot.

## Counts

- Leads reviewed: 28
- Drafts prepared in this batch: 8
- Drafts reviewed against the export: 8
- Existing draft match: 1
- No match in the reviewed export: 7
- Ambiguous: 0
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

Up to two leads per destination, chosen for a keep verdict, recorded address and coordinates where available, and a booking route the traveler can open. Editorial Arabic names are carried with `editorial_draft` review status. Hideaway and Theanna stay flagged for pronunciation review. Conflicting or missing fields stay open. All eight records stay ineligible for import.

| Property | Destination | Match | Catalog ID | Arabic name | Location | Remaining blockers |
|---|---|---|---|---|---|---|
| Hideaway Villas Bali Uluwatu | Uluwatu | No match in the reviewed export | blank | هايدواي فيلاز بالي أولواتو (pronunciation review) | Address and pin in ledger | HELM geo check; Arabic review; fee split and promotion windows |
| Mahi Mahi Villa Suites | Uluwatu | No match in the reviewed export | blank | ماهي ماهي فيلا سويتس | Booking.com address carried; official street address missing; pin corroborated | Operator street address; no official engine |
| Ametis Villa | Canggu | No match in the reviewed export | blank | أميتيس فيلا | Address and pin in ledger | Member-rate eligibility |
| Theanna Villa and Spa | Canggu | No match in the reviewed export | blank | ثيانا فيلا آند سبا (pronunciation review) | Address and pin in ledger | First for the manual booking pilot. Separate draft-preparation files kept. Checkout observation IDR 5,436,936 stays research. Villa count 29 vs 35; Aine area conflict |
| Komaneka at Tanggayuda | Ubud | No match in the reviewed export | blank | كومانيكا آت تانغايودا | Address and pin in ledger | Komaneka at Bisma stays a separate draft. Sibling selection on the brand site |
| Adiwana Dara Ayu Villas | Ubud | No match in the reviewed export | blank | أديوانا دارا أيو فيلاز | Address and pin in ledger | Adiwana Resort Jembawan stays a separate draft. Member price and cancellation wording |
| The Samaya Seminyak Bali | Seminyak | Existing draft to reuse after staff review | `4d72525f-6567-4cd2-a4d5-2f3bb7a2ee1f` | ذا سامايا سيمينياك بالي | Address and pin in ledger | External key `id:seminyak:the-samaya`, lifecycle `draft`. Match cites catalog name The Samaya Seminyak, destination Seminyak, and official page https://thesamaya.com/seminyak. The Samaya Ubud stays separate. No catalog identity link was created. Engine code idbal27608; unit section and pool not stated on the rate list |
| Impiana Private Villas Seminyak | Seminyak | No match in the reviewed export | blank | إمبيانا برايفت فيلاز سيمينياك | Address in ledger; coordinates left blank (conflicted) | Coordinates of the main and sunset sections; former-name check |

All eight candidate rows passed `helm.catalog.import.v1` in memory. Passing the schema is not import clearance. Baseline and enrichment `--check` both passed on disposable Postgres with no catalog or pricing table changes. The Samaya candidate import row is not authorized as a new create.

## Other leads, not in this batch

These 19 leads were not part of the eight-property export review. Their identity status stays pending.

| Property | Preview outcome | Match status | Why not in this batch |
|---|---|---|---|
| Karma Kandara | Proposed draft | Pending | No public booking route listed Kandara |
| Radisson Blu Bali Uluwatu | Proposed draft | Pending | Booking.com unavailable for the dates; official widget not reached |
| PinkCoco Uluwatu | Proposed draft | Pending | Coordinates missing; dated total only in EGP |
| The Bali Dream Villa Resort | Proposed draft | Pending | Locality is Pererenan; not a keep verdict |
| FRii Bali Echo Beach | Proposed draft | Pending | Hotel alternative; later pass needed |
| Eastin Ashta Resort Canggu | Proposed draft | Pending | Coordinates conflicted and left blank |
| Hanging Gardens of Bali | Proposed draft | Pending | Pin inconclusive; street address incomplete |
| The Samaya Ubud Bali | Proposed draft | Pending | Separate from The Samaya Seminyak. Coordinates missing; engine-code trap with Seminyak |
| Ubud Padi Villas | Proposed draft | Pending | Address conflict; leave address blank |
| Alaya Resort Ubud | Proposed draft | Pending | Coordinates missing |
| Adiwana Bisma | Proposed draft | Pending | Street number and pin need the official-only review already recorded |
| DISINI Luxury Spa Villas | Proposed draft | Pending | Address conflict; leave address blank |
| The Wolas Villas | Proposed draft | Pending | Coordinates official-only; not a keep verdict |
| Pradha Villas Seminyak | Proposed draft | Pending | Unit lock-off ambiguity |
| Alila Seminyak | Proposed draft | Pending | Coordinates missing; address conflicted and left blank |
| IZE Seminyak | Proposed draft | Pending | Hotel alternative; same brand runs IZE Canggu |

Full per-lead match rows: `match-status.json`. Draft records: `draft-records.json`. Manual booking notes: `shortlist.md`.
