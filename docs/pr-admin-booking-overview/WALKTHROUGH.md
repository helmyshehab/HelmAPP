# Admin Demo Booking selection overview — staging walkthrough

Booking fixture: `1099a463-daa0-4569-82ad-e58499c0753f` (six-night Ubud → Uluwatu).

Service statuses were left unchanged during diagnosis and verification (all still `pending`).

## 1. Stale Admin vs missing data

The localhost Admin process on port 3001 (`HelmAPP-trip-brief`) was serving pre-#91 confirmation labels. Against the same staging booking it showed:

- `Accommodation` (twice)
- `Activity · ubud-sacred-monkey-forest`
- No traveler-selection overview

See `01-stale-admin-generic-accommodation.png`.

Staging service rows already contained `propertyName` / `areaLabel` for both stays. The generic labels were **stale Admin code**, not missing booking data.

## 2. Current main + this PR (port 3002)

Running current main Admin against the existing staging configuration shows:

Confirm-services labels (from #91):

- `Accommodation · Ubud Village Hotel (Ubud)`
- `Accommodation · Alila Villas Uluwatu (Uluwatu)`

Traveler selection overview (this PR):

- Flight: Example economy round-trip (`economy-example`), marked illustrative
- Stays: Ubud Village Hotel (Ubud) nights 1–3 · 13500 EGP; Alila Villas Uluwatu (Uluwatu) nights 4–6 · 36000 EGP
- Activity: Sacred Monkey Forest Sanctuary
- Itinerary day 4: **Move to Uluwatu**
- Airport transfers: booked · 1500 EGP

Screenshots:

- `02-traveler-selection-flight.png`
- `03-traveler-selection-stays.png`
- `04-itinerary-day4-move.png`
- `05-confirm-services-named-stays.png`

## 3. Snapshot gaps (cannot invent)

Existing checkout snapshots do **not** provide:

- Flight route or schedule (only `selections.flightId`)
- Calendar check-in / check-out dates when the traveler chose nights-only
- Human activity names in service `details` (seed stores the slug; overview resolves via frozen demo place map when known)
- Live catalog updates after checkout (overview intentionally uses snapshot + frozen demo label maps, not live catalog lookups)
