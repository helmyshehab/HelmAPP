# Thailand Trip Mode gate

Trip Mode stays **locked** until Operations confirms every booked service.

## Rule

| Traveler state | `fulfillmentStatus` | Trip Mode |
|----------------|---------------------|-----------|
| Deposit paid, services pending | `awaiting_operations` | Preparing (no Open Trip Mode) |
| Staff confirmed all services | `confirmed` | Open |
| Needs attention on a service | still awaiting until all confirmed | Preparing |

Mobile `TripBrief` already encodes this: `TripBriefTripModeState.open` only when the booking is trip-ready (all services confirmed). Do not unlock Trip Mode for `thailand_combo` or `phuket_planner` while `fulfillmentStatus=awaiting_operations`.

## Combo checkout

1. Personalize Bangkok→Phuket combo (or help_me_choose exact dates) → preview token.
2. Save draft (combo path persists `thailandCombo` constraints).
3. Checkout prepare/pay creates `booking_kind=thailand_combo` with stays, flights, transfers, activities pending.
4. Staff confirm each service in admin demo bookings.
5. Traveler Trips shows awaiting vs confirmed; Trip Mode opens only after full confirmation.

## Deferred

Building out the Trip Mode companion UX is fine later. City expansion must not wait on Trip Mode — only on persona smoke + journey phases staying green.
