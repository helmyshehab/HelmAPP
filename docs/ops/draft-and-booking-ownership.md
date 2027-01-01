# Draft and booking write ownership

| Record | Write owner | Access through |
| --- | --- | --- |
| Private draft and package copy | Trip Builder | `/v1/trips/drafts` before the Planner takes ownership. Generic draft reads can still list saved journeys. |
| Planner draft and immutable estimate snapshots | Planner | `/v1/planner/drafts` and preview save. `planner_source` identifies ownership independently of the draft's display title or destination. Planner commands enforce versions and rebuild prices. |
| Staff-issued stay quote draft | Staff quote service and its supported planner checkout | Generic traveler editing and deletion already reject the staff-issued kind. |
| Checkout offer and mock or provider payment state | Bookings checkout | Prepared offers are used by the matching checkout path. Booking and service confirmations are separate operations. |
| Current booking services | Staff fulfillment actions | Traveler reads see a current service view. Trip Mode access and balance collection use the current services and payment state. |
| Refund ledger and provider-facing refund operation | Payment refund service | Staff may read the ledger. Administrators alone may request or retry a refund. Read, request, and retry are documented in OpenAPI. |

Generic draft edits check the owner, deletion state, and absence of a Planner source at write time. The Planner's existing snapshot and version checks continue to govern its updates. The application owns this boundary for service-role writes. Database grants and triggers also enforce the boundary for client JWT roles.

The tables remain shared where they already represent the same business record. Route contracts and owners provide the separation needed for rollout. Keep a focused compatibility test whenever adding a draft kind or a payment state.
