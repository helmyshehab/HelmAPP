# Theanna single-quote checkout rehearsal

This checkout is available in an isolated Paymob Test-mode backend. It uses the existing Flutter Trips quote screen, hosted payment, and Admin hotel queue.

## Approve one existing quote

Set `PLANNER_THEANNA_SANDBOX_APPROVAL` to one JSON object containing the approved `quoteId`, assigned `travelerId`, and positive integer `revision`. Leave it unset in shared deployments. The backend requires `NODE_ENV=test`, `PAYMENT_PROVIDER=paymob_sandbox`, and all three stay flags off:

- `PLANNER_STAFF_ISSUED_STAY_QUOTE_ENABLED=false`
- `PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED=false`
- `PLANNER_BALI_STAY_MOCK_ENABLED=false`

Provision the quote in disposable data before starting the scoped backend. The Admin quote issuance and revision API is disabled in scoped mode. The quote must belong to the assigned traveler and reference the draft Theanna place with external key `canggu--theanna-villa-and-spa-canggu`. Use only [Paymob Test credentials and integration IDs](https://developers.paymob.com/paymob-docs/need-help/faq/test-credentials).

The traveler accepts the current approved revision before preparing checkout. The backend checks the scope again inside the payment transaction, compares the full EGP amount to the accepted quote, and rejects checkout once the unpaid quote expires. Rows outside the approval are unavailable to the traveler. Settlement also checks the quote ID, revision, property, and amount frozen at checkout. An intention created for an earlier revision cannot settle under the new approval, even at the same price. Replays of the paid quote reuse the booking. Remove the approval to stop new pilot checkouts. Reconcile any already-issued hosted session before tearing down the sandbox.

## Verification recorded on 27 December 2026

- Local disposable-Postgres regression run passed 49 tests with zero skips, including the Paymob fixture, staff quotes, manual hotel booking, and refund suites.
- An isolated checkout against Paymob Egypt Test mode settled EGP 12,500.00 by verified transaction inquiry. A payment retry returned the same booking. The database held one booking, one succeeded payment intent, zero remaining balance, and one Admin hotel-queue entry. The pending voucher returned 404. Theanna stayed draft.
- No shared data or settings changed. No real hotel reservation or payment was made. This rehearsal used status inquiry. The scoped callback and replay were exercised by the fixture.

Production collection remains outside this rehearsal. Production requires a separately approved live payment path, operating procedures for fulfillment and refunds, and fresh Theanna availability and terms.
