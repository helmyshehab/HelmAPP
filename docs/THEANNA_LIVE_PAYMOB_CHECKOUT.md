# Theanna Paymob Live checkout

Live EGP collection defaults off. This path is for one unpublished Theanna stay quote and one assigned traveler. General staff quotes, exact-room stays, and the Bali mock flag remain off. This change does not provision or publish a property, issue a real quote, or book a hotel.

## Prepare an approval

A production operator needs a pre-issued, independently approved quote in the pilot database, with current supplier price, terms, and expiry. Bind the exact revision, traveler, and full EGP amount in minor units with `PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL`. The code checks the draft Theanna place, traveler, revision, and amount at checkout again. It cannot be used to issue an unrestricted quote.

| Setting | Requirement |
| --- | --- |
| `NODE_ENV` and `AUTH_PROVIDER` | `production` and `supabase_jwt` |
| `PAYMENT_PROVIDER` | `paymob_live` only on the approved pilot backend |
| `PLANNER_DETERMINISTIC_ENABLED` and `PHUKET_BOOKING_CHECKOUT_ENABLED` | Both `true` on the pilot backend to enable the shared checkout endpoints. |
| `PLANNER_THEANNA_PAYMOB_LIVE_ENABLED` | Default `false`. Set to `true` only after approval and readiness review. |
| `PLANNER_THEANNA_PAYMOB_LIVE_APPROVAL` | JSON with `quoteId`, `travelerId`, `revision`, `totalMinor` |
| Paymob account | Egypt merchant go-live approval and the live EGP card integration. Load keys and HMAC secret from the approved secret store. |
| `PAYMOB_NOTIFICATION_URL` | Permanent HTTPS URL at `/v1/planner/checkout/paymob/callback` on the pilot backend |

Send travelers through the updated app. Checkout requires explicit live-payment acknowledgement, and Paymob presents the final card payment action. The app cannot open a live intention if the prepared quote total differs from the displayed amount. Browser redirects never settle a payment.

## Before enabling or stopping the pilot

- Confirm the approved traveler can sign in, check the agreed hotel terms and cancellation fallback, and assign the operator who will book the stay after payment. Verify the production voucher store remains private.
- Configure the live Paymob callback and verify its routing. Settlement requires matching signed callback and authenticated inquiry evidence for a live Paymob order. Payment-status inquiry can recover a missed callback. A single approved quote can create one hosted checkout, and its live intention expires with the checkout offer.
- Monitor awaiting-payment bookings and unresolved refund requests. If supplier fulfillment fails, Operations can use the administrator refund flow after verifying the original live charge. Hotel cancellation alone does not refund a traveler.
- Set the enable flag to `false` to close new checkouts. Keep the same approval, Paymob configuration, and callback online while reconciling outstanding sessions and refunds. A previously issued hosted link can still be used until it expires. Use a fresh approved quote only after any earlier payment is resolved.

[Paymob go-live checklist](https://developers.paymob.com/paymob-docs/getting-started/integration-checklist) · [Paymob Intention API](https://developers.paymob.com/paymob-docs/developers/intention-apis/create-intention)

## Verification

The local Paymob fixture exercises production-mode restrictions, rejects sandbox evidence, settles the matching live-shaped order once, and reconciles an administrator refund after a lost response. The fixture blocks all non-loopback network traffic. Flutter tests cover the live-payment disclosure, explicit acknowledgement, and a changed total.

The shared adapter was also exercised against Paymob Egypt Test mode on disposable data. An EGP 12,500 test payment settled by inquiry. Retrying produced one booking, one successful payment intent, one hotel queue entry, and zero balance. The pending voucher stayed locked. No live keys, real payments, or hotel bookings were used.
