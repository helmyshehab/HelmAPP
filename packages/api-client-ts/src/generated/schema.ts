/**
 * DO NOT EDIT.
 * Generated from packages/openapi/openapi.yaml
 * Run: pnpm --filter @helm/api-client-ts codegen
 */

export interface paths {
    "/v1/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Liveness probe */
        get: operations["getHealth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Readiness probe */
        get: operations["getReady"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/meta": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Service metadata */
        get: operations["getMeta"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Current authenticated principal */
        get: operations["getMe"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/customer/profile/bootstrap": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Ensure Helm account and customer profile for the authenticated subject
         * @description Idempotent onboarding for a verified JWT subject.
         *     Account id is taken only from the JWT `sub` (never looked up or linked by email).
         *     Creates `identity.user_accounts` and `identity.customer_profiles` when missing.
         *     Repeated and concurrent calls are safe: existing account status, profile fields,
         *     and roles are preserved. If the JWT email is already used by another account,
         *     the caller's account is still created/ensured with a null primary email (no email linking).
         */
        post: operations["bootstrapCustomerProfile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/customer/profile/deletion": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the signed-in traveler's own deletion request */
        get: operations["getAccountDeletionRequest"];
        put?: never;
        /**
         * Request deletion for the signed-in traveler
         * @description Repeated requests return the original request. Staff review and fulfill the request.
         */
        post: operations["requestAccountDeletion"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/account-deletions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List open traveler account deletion requests for administrators */
        get: operations["listOpenAccountDeletions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/account-deletions/{userId}/fulfill": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Fulfill a reviewed traveler account deletion request
         * @description Accounts with booking or quote records require retention review. A failed identity provider deletion can be retried.
         */
        post: operations["fulfillAccountDeletion"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/drafts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List the caller's private trip drafts
         * @description Returns only drafts owned by the verified JWT subject that have not
         *     been soft-deleted. Status is always `draft` (server-controlled).
         */
        get: operations["listTripDrafts"];
        put?: never;
        /**
         * Create a private trip draft for the authenticated subject
         * @description Ownership is taken only from the verified JWT `sub`.
         *     `destinationId` and `title` may be null or omitted.
         *     `constraints` must be a JSON object when provided (defaults to `{}`).
         *     Status is always set to `draft` by the server.
         *     When `clientRequestKey` is provided, create is idempotent for that
         *     authenticated owner: replaying the same key returns the original draft
         *     (same `id`) instead of inserting a second row.
         */
        post: operations["createTripDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/drafts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get one of the caller's trip drafts by id
         * @description Returns 404 when the draft is missing, soft-deleted, or owned by
         *     another customer.
         */
        get: operations["getTripDraft"];
        put?: never;
        post?: never;
        /**
         * Soft-delete one of the caller's Build journeys
         * @description Sets `deleted_at` so the draft disappears from Build list/get.
         *     Ownership is taken only from the verified JWT subject. Cross-owner
         *     drafts return 404. Idempotent: repeating delete for an already
         *     soft-deleted owned draft returns 204. Drafts linked to a simulated
         *     paid booking (`demo_trip_bookings`) cannot be deleted and return 409.
         *     Submitted unpaid trip requests do not block deletion; the request
         *     snapshot and Admin/Trips visibility remain.
         */
        delete: operations["deleteTripDraft"];
        options?: never;
        head?: never;
        /**
         * Partially update one of the caller's trip drafts
         * @description Omitted fields are preserved. Explicit null clears nullable fields
         *     (`destinationId`, `title`). `constraints` must be a JSON object when
         *     provided. Status remains server-controlled as `draft`.
         *     Returns 404 when the draft is missing or owned by another customer.
         */
        patch: operations["updateTripDraft"];
        trace?: never;
    };
    "/v1/trips/drafts/{id}/itinerary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get the caller's private itinerary for a trip draft
         * @description Returns ordered days and nested items for a draft owned by the
         *     verified JWT subject. Days and items are ordered by ascending
         *     `position`. An owned draft with no itinerary returns `{ "days": [] }`.
         *     A day with no items returns `items: []`. Nullable `label`, `title`,
         *     and `notes` are preserved as stored.
         *     Returns 400 when `{id}` is not a UUID.
         *     Returns 404 when the draft is missing or owned by another customer
         *     (same public error in both cases).
         */
        get: operations["getTripDraftItinerary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/refunds": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read a booking's refund ledger and settled charges as staff */
        get: operations["listStaffPaymentRefunds"];
        put?: never;
        /**
         * Request a refund on a settled charge as an administrator
         * @description Reuse the same clientRequestKey when retrying the same refund request.
         */
        post: operations["requestStaffPaymentRefund"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/refunds/{refundId}/retry": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Reconcile or retry an existing refund as an administrator */
        post: operations["retryStaffPaymentRefund"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/trips/demo-bookings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List up to 25 recent demo bookings or find an exact booking ID */
        get: operations["listStaffDemoTripBookings"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/trips/demo-bookings/{id}/services/{serviceId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update a demo booking service checklist item as staff
         * @description Requires a database-backed operator or administrator role. Confirming requires service-specific details. Retrying the same confirmed payload preserves the original confirmedAt timestamp.
         */
        patch: operations["updateDemoBookingService"];
        trace?: never;
    };
    "/v1/admin/trips/demo-bookings/{id}/services/{serviceId}/rebook": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Record a confirmed replacement for a manually cancelled Thailand stay
         * @description Requires a database-backed administrator role. Staff confirm that the property, dates, guests, and other traveler terms are unchanged. The new service uses a new hotel confirmation reference and has no voucher until staff upload one to the replacement service. The original service and cancellation are retained. This action collects no money and issues no refund.
         */
        post: operations["recordThailandStayReplacement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/trips/demo-bookings/{id}/services/{serviceId}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Record a hotel-confirmed cancellation of a property-level Thailand stay
         * @description Requires a database-backed administrator role. The stay must be confirmed on a paid booking. Retrying the same reason and reference returns the original cancellation. The active voucher is removed from the booking. Refunds are requested separately.
         */
        post: operations["recordThailandStayCancellation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/trips/demo-bookings/{id}/services/{serviceId}/document": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Issue a short-lived signed download URL for staff */
        get: operations["getStaffDemoBookingServiceDocument"];
        put?: never;
        /** Upload a private ticket or voucher for a booking service */
        post: operations["uploadDemoBookingServiceDocument"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/hotel-bookings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List paid property-level stays awaiting a hotel booking made by staff
         * @description Requires a database-backed operator or administrator role. Lists paid Bali mock stays that are not confirmed and have no confirmed hotel reservation, oldest booking first.
         */
        get: operations["listHotelBookingQueue"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/hotel-bookings/{serviceId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get a stay's accepted booking snapshot and recorded hotel reservation
         * @description Accepted terms come only from the booking snapshot frozen at checkout, never from the current catalog. Supplier cost and internal notes are staff-only.
         */
        get: operations["getHotelBooking"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/hotel-bookings/{serviceId}/reservation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Record or update the hotel reservation staff made outside HELM
         * @description Records the booking channel, actual supplier cost, confirmation reference, internal notes, and the booked terms. Material differences from the accepted terms (property, dates, guests, or another flagged change) need the traveler's acceptance of that exact version before confirmation. A traveler price increase blocks confirmation until HELM can collect and reconcile the difference. Supplier cost never changes the accepted total. A confirmed reservation cannot be changed. No supplier call or payment is made.
         */
        put: operations["recordHotelReservation"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/hotel-bookings/{serviceId}/voucher": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Attach a validated PDF voucher to the stay in private storage
         * @description Accepts only a complete PDF up to 10 MB. The traveler can open it only after the stay is confirmed. A failed upload leaves the previous voucher in place.
         */
        post: operations["uploadHotelBookingVoucher"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/hotel-bookings/{serviceId}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Cancel a confirmed hotel stay so staff can book a replacement
         * @description Marks the confirmed reservation cancelled and keeps it, its voucher, and its history. The stay returns to the hotel queue with a traveler-facing note. The traveler can no longer open the cancelled voucher. No charge, refund, or supplier call is made. The staff reason is never shown to the traveler.
         */
        post: operations["cancelHotelBooking"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/hotel-bookings/{serviceId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Confirm the stay from its recorded hotel reservation
         * @description Requires a confirmation reference, no traveler price increase, and, when terms changed materially, the traveler's acceptance of the current version. Records who confirmed the stay and when. Repeating the request after success returns the same confirmation with `replayed: true`.
         */
        post: operations["confirmHotelBooking"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/demo-bookings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List simulated bookings owned by the caller */
        get: operations["listDemoTripBookings"];
        put?: never;
        /**
         * Complete simulated checkout using a current saved quote
         * @description The first successful checkout saves a snapshot. Retrying the same draft and quote returns that booking, even after the quote itself expires.
         */
        post: operations["createDemoTripBooking"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/demo-bookings/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get one simulated booking owned by the caller */
        get: operations["getDemoTripBooking"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/demo-bookings/{id}/services/{serviceId}/document": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Issue a short-lived signed URL for a confirmed service to the booking owner */
        get: operations["getDemoBookingServiceDocument"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/demo-bookings/{id}/services/{serviceId}/hotel-change": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Show the booking owner how the hotel booking differs from the accepted stay
         * @description Never includes supplier cost, booking channel, or internal notes.
         */
        get: operations["getHotelChange"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/demo-bookings/{id}/services/{serviceId}/hotel-change/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Accept one exact version of the changed hotel terms
         * @description Records acceptance only. No payment is taken, and a higher total keeps the stay unconfirmed.
         */
        post: operations["acceptHotelChange"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/support/threads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List booking support conversations owned by the caller */
        get: operations["listSupportThreads"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/support/threads/by-booking/{bookingId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Open the support conversation for a booking owned by the caller */
        get: operations["getSupportThreadByBooking"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/support/threads/by-booking/{bookingId}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Send a traveler support message for a booking (creates the thread on first send)
         * @description Creates the booking's support thread if missing. Retries with the same
         *     clientRequestKey return the existing message and thread without duplicates.
         */
        post: operations["postSupportMessageByBooking"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/support/threads/{threadId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get one support conversation owned by the caller */
        get: operations["getSupportThread"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/support/threads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List booking support conversations for staff */
        get: operations["listStaffSupportThreads"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/support/threads/{threadId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Open a support conversation for staff */
        get: operations["getStaffSupportThread"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/support/threads/{threadId}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Send a staff reply in a support conversation
         * @description Retries with the same clientRequestKey do not create duplicate messages.
         */
        post: operations["postStaffSupportMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/trips/requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List up to 25 recent trip requests or find an exact request ID */
        get: operations["listStaffTripRequests"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/trips/requests/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a trip request for staff review */
        get: operations["getStaffTripRequest"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Move a trip request to under review or declined
         * @description Allowed transitions - submitted→under_review|declined; under_review→declined.
         *     Declined is final in v1. Optional staffNote is staff-only.
         */
        patch: operations["updateStaffTripRequest"];
        trace?: never;
    };
    "/v1/trips/requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List trip requests owned by the caller */
        get: operations["listTripRequests"];
        put?: never;
        /**
         * Retired — manual trip request creation is no longer accepted
         * @deprecated
         * @description Manual trip-request creation is retired. Historical requests for a draft
         *     still return the existing snapshot (idempotent). New creates return 410.
         *     Travelers should save a draft or proceed to payment when checkout is enabled.
         */
        post: operations["createTripRequest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/requests/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a trip request owned by the caller */
        get: operations["getTripRequest"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/drafts/{id}/quote": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["TripDraftId"];
            };
            cookie?: never;
        };
        /**
         * Get the caller's current draft quote
         * @description Returns 404 if the draft is inaccessible, the quote is missing or expired, the draft has changed, or the demo rate version has changed.
         */
        get: operations["getTripDraftQuote"];
        put?: never;
        /**
         * Calculate and save a demo quote for the caller's saved Ubud draft
         * @description Replaces the previous quote using server-side demo rates. The quote expires after 30 minutes.
         */
        post: operations["createTripDraftQuote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/live-quote-pilot": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Observe exact-date flight and hotel prices for the Phuket pilot
         * @description Authenticated, default-off test path for two adults. Observations are
         *     separate from planner estimates and checkout. Transfer references apply
         *     to the displayed hotel, pickup date, and time only.
         */
        post: operations["observePhuketLiveQuotePilot"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/selected-hotel-quote": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Check a fixed-date stay total for a selected Phuket hotel
         * @description Default-off pilot for two adults. Returns an observed after-tax USD stay
         *     total if the curated hotel has a verified mapping and quote. Observations
         *     are not authoritative estimate line items. Live calls stay off in automated tests.
         */
        post: operations["checkSelectedHotelQuote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/checkout/prepare": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Prepare a Phuket planner checkout offer (default-off)
         * @description Revalidates itinerary and pricing, then returns a bound offer with deposit/full
         *     amounts. Gated by `PHUKET_BOOKING_CHECKOUT_ENABLED` (default off). Mock payments only.
         */
        post: operations["preparePhuketCheckoutOffer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/checkout/pay": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Accept offer and collect mock payment or open hosted Paymob checkout */
        post: operations["payPhuketCheckoutOffer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/checkout/bookings/{id}/pay-balance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Pay remaining balance after Operations confirmation (mock) */
        post: operations["payPhuketBookingBalance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/checkout/bookings/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Traveler Phuket booking payment and fulfillment status */
        get: operations["getPhuketBookingPayment"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/generate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Generate a validated Phuket itinerary (deterministic, AI disabled)
         * @description Prompt 5 baseline/fallback planner. Authenticated, read-only, and gated by
         *     server flag `PLANNER_DETERMINISTIC_ENABLED` (default off → 404).
         *     Returns a validated plan with a complete estimate, a validated plan with a
         *     clearly incomplete estimate, or no-match with blocking constraints.
         *     Does not save drafts, submit trip requests, call AI providers, or take payment.
         *     Live itinerary mode may return the first complete trip with liveSearch.status
         *     comparing while bounded date comparison continues.
         */
        post: operations["generatePlannerItinerary"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/live-search/{sessionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Poll progressive live itinerary search status
         * @description Owner-scoped poll for flexible live search comparison. Continues only while
         *     the traveler can see status (poll keeps comparisonVisible). Returns dates
         *     checked, alternate complete options, and selectionReason only when finished.
         */
        get: operations["getPlannerLiveSearch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/live-search/{sessionId}/select": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Select a better live-search alternate with a full validated plan
         * @description Owner-scoped selection of an alternate complete trip. Returns the full
         *     itinerary, itemized EGP estimate, and a new checkout preview credential.
         *     Valid stored evidence is reused without provider calls. Expired evidence
         *     is refreshed for the selected option only; checkout requires traveler
         *     acceptance of a complete current quote. Failed refresh leaves the
         *     accepted plan unchanged. Rejects expired sessions, unknown options, and
         *     other travelers' sessions.
         */
        post: operations["selectPlannerLiveSearchAlternate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/personalize": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Generate a personalized Phuket itinerary (mock AI)
         * @description Prompt 6 personalization. Gated by `PLANNER_PERSONALIZATION_ENABLED` and requires
         *     `PLANNER_DETERMINISTIC_ENABLED` for fallback. Returns a preview token for optional save.
         */
        post: operations["personalizePlannerItinerary"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/previews/{token}/save": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Save a planner preview as an owned draft */
        post: operations["savePlannerPreview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/drafts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a planner-managed draft with itinerary */
        get: operations["getPlannerDraft"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/drafts/{id}/replace-stay": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Replace the stay on a planner draft (optimistic version) */
        post: operations["replacePlannerDraftStay"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/drafts/{id}/replace-experience": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Replace an experience on a planner draft */
        post: operations["replacePlannerDraftExperience"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/drafts/{id}/remove-experience": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Remove an experience from a planner draft and reprice */
        post: operations["removePlannerDraftExperience"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/drafts/{id}/regenerate-day": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Regenerate one day on a planner draft */
        post: operations["regeneratePlannerDraftDay"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/drafts/{id}/refresh-preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Preview a refreshed plan and estimate without mutating the draft
         * @description Revalidates and reprices the saved itinerary. The draft row is unchanged
         *     until the traveler accepts via acceptPlannerDraftRefresh.
         */
        post: operations["previewPlannerDraftRefresh"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/planner/drafts/{id}/accept-refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Accept a refresh preview onto the same draft
         * @description Atomically saves the previewed plan and estimate to the same draft and
         *     bumps planVersion. If the draft or live quote drifted, a new preview is required.
         */
        post: operations["acceptPlannerDraftRefresh"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/packages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List published Build-compatible packages
         * @description Returns only packages with `publish_status=published` and validated
         *     `trip_preview` v1 or legacy `ubud_trip_preview` v1 content. Legacy
         *     metadata-only rows are omitted.
         */
        get: operations["listPackages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/packages/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a published Build-compatible package by slug */
        get: operations["getPackage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/packages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List all packages for staff */
        get: operations["adminListPackages"];
        put?: never;
        /** Create an unpublished package */
        post: operations["adminCreatePackage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/packages/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a package for staff editing */
        get: operations["adminGetPackage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update an unpublished package
         * @description Published packages must be unpublished before content or titles can change.
         */
        patch: operations["adminUpdatePackage"];
        trace?: never;
    };
    "/v1/admin/packages/{id}/unpublish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Unpublish a package before editing */
        post: operations["adminUnpublishPackage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/packages/{id}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Publish a Build-compatible package
         * @description Validates `trip_preview` v1 or legacy `ubud_trip_preview` v1 content,
         *     Build selections, itinerary consistency, and that hotel/stops are
         *     published places for the package destination (Ubud or Istanbul).
         */
        post: operations["adminPublishPackage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/packages/{id}/cover": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Upload or replace a package cover image
         * @description Administrator / super-administrator only. Multipart upload (`file` + `altTextEn`,
         *     optional `altTextAr`). JPEG/PNG/WebP, max 5 MiB. Uploads the new storage object
         *     before an atomic DB cover replacement. Does not change publish_status.
         *     Concurrent uploads are serialized per package; conflicts return 409.
         */
        post: operations["adminUploadPackageCover"];
        /**
         * Remove the active package cover
         * @description Administrator / super-administrator only. Deactivates the active cover link.
         *     Storage objects are removed only when the media asset has no remaining active
         *     references. Does not change publish_status.
         */
        delete: operations["adminDeletePackageCover"];
        options?: never;
        head?: never;
        /**
         * Update package cover alt text
         * @description Administrator / super-administrator only. Updates EN/AR alt text on the active
         *     cover media asset. Does not change publish_status.
         */
        patch: operations["adminUpdatePackageCoverAlt"];
        trace?: never;
    };
    "/v1/destinations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List published destinations */
        get: operations["listDestinations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/destinations/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a published destination by slug */
        get: operations["getDestination"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/places": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Search published catalog places */
        get: operations["listCatalogPlaces"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/places/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a published place by slug */
        get: operations["getCatalogPlace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/categories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Catalog category taxonomy */
        get: operations["listCatalogCategories"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Active catalog tags */
        get: operations["listCatalogTags"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/geo/countries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List countries (public read-only)
         * @description Canonical `geo.countries` lookup for pickers. Read-only; no write methods on `/v1/geo/*`.
         *     Optional `includeMedia=true` attaches resolved country media (portrait/hero/cover)
         *     with signed URLs. Refresh by re-fetching before `expiresAt`.
         */
        get: operations["listGeoCountries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/geo/countries/{code}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get one country with resolved media (public read-only)
         * @description Returns a single `geo.countries` row with resolved country media for the
         *     requested platform (platform-specific, else shared). Signed media URLs
         *     expire; refresh by re-fetching before `expiresAt`.
         */
        get: operations["getGeoCountry"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/geo/cities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List cities (public read-only)
         * @description Canonical `geo.cities` lookup. Prefer filtering by `country` (ISO-3166-1 alpha-2).
         *     Read-only; no write methods on `/v1/geo/*`.
         */
        get: operations["listGeoCities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/destinations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Staff list of catalog destinations (includes unpublished) */
        get: operations["adminListCatalogDestinations"];
        put?: never;
        /**
         * Create a draft catalog destination
         * @description Always creates `lifecycleStatus=draft` for every actor (operator or administrator).
         *     Clients must not supply a lifecycle status; any such field is rejected by the implementation.
         */
        post: operations["adminCreateCatalogDestination"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/destinations/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a catalog destination by id (staff) */
        get: operations["adminGetCatalogDestination"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update a catalog destination
         * @description Operators may update only curatable lifecycles (draft, pending_verification, quality_hold, rejected).
         *     Slug may be changed only before publication. Published slugs are immutable via this
         *     endpoint; exceptional post-publish renames require a dedicated audited redirect/alias
         *     flow (not part of this contract surface).
         */
        patch: operations["adminUpdateCatalogDestination"];
        trace?: never;
    };
    "/v1/admin/catalog/destinations/{id}/transition": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Transition destination lifecycle
         * @description Follows the shared catalog lifecycle state machine (same edges as Step 5 places).
         *     Allowed from → to transitions (runtime-validated against the current DB status):
         *
         *     - draft → pending_verification, quality_hold, archived, rejected
         *     - pending_verification → verified, quality_hold, rejected, draft
         *     - quality_hold → pending_verification, rejected, archived, draft
         *     - verified → approved, rejected, pending_verification
         *     - approved → published, rejected, archived
         *     - published → archived
         *     - rejected → draft, pending_verification, archived
         *     - archived → draft
         *
         *     Same-status transitions (`from === to`) are allowed for every status (no-op).
         *     Invalid edges return HTTP 400.
         *     Stale concurrent updates (row lifecycle no longer matches the expected
         *     from-status used for optimistic concurrency) return HTTP 409.
         *
         *     Admin-only target statuses: verified, approved, published, archived.
         *     Operators may submit for verification, quality_hold, and other non-admin targets; reaching
         *     those admin-only targets requires administrator or super-administrator.
         */
        post: operations["adminTransitionCatalogDestination"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/destinations/{id}/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Replace destination tags (explicit set)
         * @description Manual tag editing uses explicit replacement semantics — the provided `tagSlugs`
         *     become the full tag set for the destination (transactional). JSON import remains
         *     additive and is unchanged by this contract.
         */
        put: operations["adminReplaceCatalogDestinationTags"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/destinations/{id}/cover": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Upload or replace a destination cover image
         * @description Administrator / super-administrator only. Multipart upload (`file` + `altTextEn`,
         *     optional `altTextAr`). JPEG/PNG/WebP, max 5 MiB. Uploads the new storage object
         *     before an atomic DB cover replacement. Does not change lifecycle or published_at.
         *     Concurrent uploads are serialized per destination; conflicts return 409.
         */
        post: operations["adminUploadDestinationCover"];
        /**
         * Remove the active destination cover
         * @description Administrator / super-administrator only. Deactivates the active cover link.
         *     Storage objects are removed only when the media asset has no remaining active
         *     references. Does not change lifecycle or published_at.
         */
        delete: operations["adminDeleteDestinationCover"];
        options?: never;
        head?: never;
        /**
         * Update destination cover alt text
         * @description Administrator / super-administrator only. Updates EN/AR alt text on the active
         *     cover media asset. Does not change lifecycle or published_at.
         */
        patch: operations["adminUpdateDestinationCoverAlt"];
        trace?: never;
    };
    "/v1/admin/audit-events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List audit events for an entity
         * @description Restricted to administrator and super-administrator. Operators must rely on
         *     lifecycle actor timestamps on the destination resource instead of this API.
         */
        get: operations["adminListAuditEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/countries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Staff list of geo countries */
        get: operations["adminListCatalogCountries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/countries/{code}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Staff country detail with media slots */
        get: operations["adminGetCatalogCountry"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/countries/{code}/media/{role}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Upload or replace country media for a role/platform slot
         * @description Administrator / super-administrator only. Multipart upload (`file` + `altTextEn`,
         *     optional `altTextAr`, `attribution`, `sourceUrl`). JPEG/PNG/WebP, max 5 MiB.
         *     Platform defaults to `shared`. Concurrent uploads for the same slot return 409.
         */
        post: operations["adminUploadCountryMedia"];
        /** Remove active country media for a role/platform slot */
        delete: operations["adminDeleteCountryMedia"];
        options?: never;
        head?: never;
        /** Update country media alt text and attribution */
        patch: operations["adminUpdateCountryMediaMetadata"];
        trace?: never;
    };
    "/v1/admin/catalog/exports/bali-identity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Staff read-only Bali catalog identity export
         * @description Returns Bali destinations, places, and intake identity mappings in every
         *     lifecycle status. The query is scoped on the server and runs in a
         *     read-only transaction. The payload excludes credentials, traveler data,
         *     pricing, contact details, and staff notes.
         */
        get: operations["adminExportBaliCatalogIdentity"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/places": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Staff list of catalog places (includes unpublished) */
        get: operations["adminListCatalogPlaces"];
        put?: never;
        /** Create a draft catalog place */
        post: operations["adminCreateCatalogPlace"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/places/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Staff hydrate of a catalog place (includes media) */
        get: operations["adminGetCatalogPlace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/places/{id}/cover": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Upload or replace a place cover image
         * @description Administrator / super-administrator only. Multipart upload (`file` + `altTextEn`,
         *     optional `altTextAr`). JPEG/PNG/WebP, max 5 MiB. Uploads the new storage object
         *     before an atomic DB cover replacement. Does not change lifecycle or published_at.
         *     Concurrent uploads are serialized per place; conflicts return 409.
         */
        post: operations["adminUploadPlaceCover"];
        /**
         * Remove the active place cover
         * @description Administrator / super-administrator only. Deactivates the active cover link.
         *     Storage objects are removed only when the media asset has no remaining active
         *     references. Does not change lifecycle or published_at.
         */
        delete: operations["adminDeletePlaceCover"];
        options?: never;
        head?: never;
        /**
         * Update place cover alt text
         * @description Administrator / super-administrator only. Updates EN/AR alt text on the active
         *     cover media asset. Does not change lifecycle or published_at.
         */
        patch: operations["adminUpdatePlaceCoverAlt"];
        trace?: never;
    };
    "/v1/admin/catalog/places/{id}/transition": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Transition place lifecycle (verify/approve/publish/reject/archive) */
        post: operations["adminTransitionCatalogPlace"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/import-runs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List catalog import runs (newest first)
         * @description Staff-readable history of dry-run and apply runs from catalog.import_runs.
         *     Does not return original JSON payloads (not stored). Use GET by id for error details.
         *     Pagination total is authoritative for the filtered set — do not invent global totals.
         */
        get: operations["adminListCatalogImportRuns"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/import-runs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get one catalog import run with error report
         * @description Returns run metadata, summary counts, and stored error_report.
         *     Does not include the original import JSON (not persisted).
         *     For actor audit trail, use GET /v1/admin/audit-events?entityType=import_run&entityId=…
         */
        get: operations["adminGetCatalogImportRun"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Validate or apply curated JSON catalog import */
        post: operations["adminImportCatalog"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/intake/templates/csv": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Download UTF-8 CSV inventory intake example */
        get: operations["adminGetCatalogIntakeCsvTemplate"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/intake/templates/xlsx": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Download .xlsx intake template (Inventory + Sources sheets) */
        get: operations["adminGetCatalogIntakeXlsxTemplate"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/intake/dry-run": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Dry-run staff CSV/XLSX catalog intake
         * @description Operators and administrators may preview. Persists private import_runs + intake
         *     batch/row history. Does not write catalog destinations/places/offers.
         *     Rejects formulas, macros, oversized files, and unsupported types.
         */
        post: operations["adminDryRunCatalogIntake"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/intake/batches/{batchId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get spreadsheet intake batch and row history */
        get: operations["adminGetCatalogIntakeBatch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/intake/batches/{batchId}/apply": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Apply a reviewed spreadsheet intake batch
         * @description Administrators and super-administrators only. Creates draft catalog places via the
         *     existing import writer. Matched rows are left unchanged by default. Explicit
         *     propose_revision actions use the provenance revision workflow. reference_price is
         *     intake evidence only and never writes pricing offers, rates, or estimates.
         *     Concurrent/repeated apply is idempotent per successful row.
         */
        post: operations["adminApplyCatalogIntakeBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/enrichment/permissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List source permissions usable for enrichment review */
        get: operations["adminListEnrichmentPermissions"];
        put?: never;
        /**
         * Record an approved source permission for enrichment
         * @description Stores independent retrieve/retain/model/display flags. A URL or workbook
         *     permission_reference alone cannot authorize model processing.
         */
        post: operations["adminCreateEnrichmentPermission"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/enrichment/permissions/{id}/excerpts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List excerpts for a source permission */
        get: operations["adminListEnrichmentExcerpts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/enrichment/permissions/{id}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Revoke a source permission (administrator+) */
        post: operations["adminRevokeEnrichmentPermission"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/enrichment/excerpts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Store a bounded staff-supplied source excerpt
         * @description Raw excerpt text is staff-only, retention-bound, and never logged in full.
         *     Outbound fetch/scrape is disabled in this API.
         */
        post: operations["adminCreateEnrichmentExcerpt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/enrichment/excerpts/purge-expired": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Purge retention-elapsed enrichment excerpts */
        post: operations["adminPurgeExpiredEnrichmentExcerpts"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/enrichment/jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start enrichment from a successfully applied intake row
         * @description Resolves the canonical entity from the intake row outcome on the server.
         *     Preview matches, conflicts, failed/skipped rows, and client-supplied entity
         *     IDs cannot start enrichment. Uses the mock AI adapter (zero provider spend).
         */
        post: operations["adminStartEnrichmentJob"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/enrichment/jobs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get enrichment job status and staff review payload */
        get: operations["adminGetEnrichmentJob"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/enrichment/jobs/{id}/retry": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Retry a failed enrichment job under claim fencing */
        post: operations["adminRetryEnrichmentJob"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/revisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List revisions for a catalog entity */
        get: operations["adminListCatalogRevisions"];
        put?: never;
        /** Create a draft entity revision proposal */
        post: operations["adminCreateCatalogRevision"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/revisions/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Submit a draft revision for review */
        post: operations["adminSubmitCatalogRevision"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/revisions/{id}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Approve a pending revision (administrator+)
         * @description Locks the parent entity first. On success stores applied_result.
         *     Retry returns the same applied_result even after later edits.
         *     Stale base_content_revision persists status=stale then returns 409.
         */
        post: operations["adminApproveCatalogRevision"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/revisions/{id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Reject a pending revision (administrator+)
         * @description Locks the parent entity first, then rejects only when status is still
         *     pending_review. Cannot overwrite an already approved revision.
         */
        post: operations["adminRejectCatalogRevision"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/revisions/{id}/evidence": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Attach field evidence to a revision */
        post: operations["adminAttachCatalogFieldEvidence"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/protected-fields/protect": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Protect a catalog field from overwrite */
        post: operations["adminProtectCatalogField"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/protected-fields/release": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Release a protected catalog field */
        post: operations["adminReleaseCatalogField"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/places/{id}/experiences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List experiences hosted at a venue place */
        get: operations["adminListPlaceExperiences"];
        put?: never;
        /** Create a draft experience at a venue place */
        post: operations["adminCreatePlaceExperience"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/experiences/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Staff hydrate of an experience */
        get: operations["adminGetCatalogExperience"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/catalog/experiences/{id}/transition": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Transition experience lifecycle */
        post: operations["adminTransitionCatalogExperience"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/hotel-quotes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List staff-issued hotel quotes
         * @description Requires a database-backed operator or administrator role. Includes staff-only internal cost and notes. Does not publish the quoted place.
         */
        get: operations["listStaffStayQuotes"];
        put?: never;
        /**
         * Issue a property-level stay quote for one traveler
         * @description Quotes an accommodation place, including an unpublished draft, for one traveler and stay. Records traveler-facing total in EGP, included terms, cancellation terms, and expiry. Unknown terms must be marked. Internal cost and notes stay staff-only. Does not publish the place, require a supplier mapping, or enable exact-room sales.
         */
        post: operations["issueStaffStayQuote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/hotel-quotes/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a staff-issued stay quote */
        get: operations["getStaffStayQuote"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Revise a staff-issued stay quote
         * @description An edit raises the revision and clears the traveler's earlier acceptance.
         */
        patch: operations["reviseStaffStayQuote"];
        trace?: never;
    };
    "/v1/trips/hotel-quotes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List stay quotes issued to the signed-in traveler */
        get: operations["listTravelerStayQuotes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/hotel-quotes/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Review a stay quote issued to the signed-in traveler
         * @description Internal cost and staff notes are omitted.
         */
        get: operations["getTravelerStayQuote"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/trips/hotel-quotes/{id}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Accept the current unexpired stay quote
         * @description Only the assigned traveler may accept the current revision. An edit requires a fresh acceptance.
         */
        post: operations["acceptTravelerStayQuote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        HealthResponse: {
            /** @enum {string} */
            status: "ok";
            /** @example helm-backend */
            service: string;
            /** Format: date-time */
            timestamp?: string;
        };
        ReadyResponse: {
            /** @enum {string} */
            status: "ok" | "degraded" | "unavailable";
            /** @example helm-backend */
            service: string;
            checks: {
                /** @enum {string} */
                database: "ok" | "skipped" | "failed";
            };
            detail?: string;
            /** Format: date-time */
            timestamp?: string;
        };
        MetaResponse: {
            /** @example Helm حلم */
            name: string;
            /** @example 0.1.0 */
            version: string;
            /** @example v1 */
            apiVersion: string;
            /** @description Full commit SHA of the running API build when deployment metadata is available. */
            buildSha?: string;
        };
        MeResponse: {
            /** Format: uuid */
            userId: string;
            /** Format: email */
            email?: string;
            roles: components["schemas"]["AppRole"][];
            /**
             * @description database = identity.user_roles; fallback = fail-closed customer-only
             * @enum {string}
             */
            rolesSource: "database" | "fallback";
        };
        AccountDeletionRequest: {
            /** Format: date-time */
            requestedAt: string;
            /** @enum {string} */
            status: "pending" | "processing" | "completed";
        };
        BootstrapCustomerProfileResponse: {
            /**
             * Format: uuid
             * @description Always equal to the verified JWT subject
             */
            userId: string;
            /**
             * Format: email
             * @description Account primary email when present (may be omitted on email collision)
             */
            email?: string | null;
            /**
             * @description Preserved when the account already existed
             * @example active
             */
            accountStatus: string;
            displayName?: string | null;
            /** @example ar */
            preferredLocale: string;
            /** @example EGP */
            preferredCurrency: string;
            /** @description True when this call inserted the Helm account row */
            accountCreated: boolean;
            /** @description True when this call inserted the customer profile row */
            profileCreated: boolean;
        };
        /**
         * @description Server-controlled trip draft lifecycle (Draft-only in v1)
         * @enum {string}
         */
        TripDraftStatus: "draft";
        TripDraft: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            destinationId: string | null;
            title: string | null;
            /** @description Opaque JSON object (dates, budget, party, pace, interests, …) */
            constraints: {
                [key: string]: unknown;
            };
            status: components["schemas"]["TripDraftStatus"];
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        TripDraftListResponse: {
            items: components["schemas"]["TripDraft"][];
        };
        CreateTripDraftRequest: {
            /** Format: uuid */
            destinationId?: string | null;
            title?: string | null;
            /** @description Must be a JSON object; defaults to `{}` when omitted */
            constraints?: {
                [key: string]: unknown;
            };
            /**
             * @description Optional owner-scoped idempotency key. Replaying create with the
             *     same key for the same authenticated subject returns the original
             *     draft without creating another row.
             */
            clientRequestKey?: string;
        };
        /**
         * @description Partial update. Omitted fields are preserved.
         *     Explicit null clears `destinationId` or `title`.
         */
        UpdateTripDraftRequest: {
            /** Format: uuid */
            destinationId?: string | null;
            title?: string | null;
            /** @description Must be a JSON object when provided */
            constraints?: {
                [key: string]: unknown;
            };
        };
        CreateDemoTripBookingRequest: {
            /** Format: uuid */
            draftId: string;
            /** Format: uuid */
            quoteId: string;
        };
        CreateTripRequestRequest: {
            /** Format: uuid */
            draftId: string;
            /** @description Required for Phuket planner drafts to reject stale submissions */
            expectedPlanVersion?: number;
        };
        UpdateTripRequestRequest: {
            /** @enum {string} */
            status: "under_review" | "declined";
            staffNote?: string | null;
        };
        TripRequest: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            draftId: string;
            title: string | null;
            destinationSlug: string;
            /** @enum {string} */
            status: "submitted" | "under_review" | "declined";
            /** @description Immutable Build itinerary snapshot at submit */
            constraints: {
                [key: string]: unknown;
            };
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        StaffTripRequest: components["schemas"]["TripRequest"] & {
            /** Format: uuid */
            userId: string;
            staffNote: string | null;
        };
        TripRequestList: {
            items: components["schemas"]["TripRequest"][];
        };
        StaffTripRequestList: {
            items: components["schemas"]["StaffTripRequest"][];
        };
        DemoTripBooking: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            draftId: string;
            title: string | null;
            /** @enum {string} */
            status: "pending_confirmation" | "confirmed";
            services: components["schemas"]["DemoBookingService"][];
            quote: components["schemas"]["TripDraftQuote"];
            constraints: {
                [key: string]: unknown;
            };
            /** Format: date-time */
            createdAt: string;
            /** @enum {string} */
            bookingKind?: "ubud_demo" | "phuket_planner" | "thailand_combo" | "bali_stay_mock";
            /** @enum {string} */
            paymentStatus?: "awaiting_payment" | "deposit_paid" | "paid_in_full";
            /** @enum {string} */
            fulfillmentStatus?: "awaiting_operations" | "confirmed";
            /** @description Server decision on whether payment and current services open Trip Mode. */
            tripModeAvailable?: boolean;
            currency?: string;
            totalMinor?: number;
            depositMinor?: number;
            balanceMinor?: number;
            amountPaidMinor?: number;
            /** Format: date */
            balanceDueDate?: string | null;
            /** @description Succeeded refunds. `amountPaidMinor` still counts what was charged. */
            amountRefundedMinor?: number;
            /** @description Refunds sent to the payment provider whose answer is not yet known. */
            refundPendingMinor?: number;
            /**
             * @description Server decision on balance collection. False once any refund is pending or
             *     succeeded, and until Operations confirms every service.
             */
            canPayBalance?: boolean;
            syntheticPricing?: boolean;
            mockPayment?: boolean;
        };
        StaffDemoTripBooking: {
            /** Format: uuid */
            id: string;
            title: string | null;
            /** @enum {string} */
            status: "pending_confirmation" | "confirmed";
            services: components["schemas"]["DemoBookingService"][];
            quote: components["schemas"]["TripDraftQuote"];
            constraints: {
                [key: string]: unknown;
            };
            /** Format: date-time */
            createdAt: string;
            /** @enum {string} */
            bookingKind?: "ubud_demo" | "phuket_planner" | "thailand_combo" | "bali_stay_mock";
            /** @enum {string} */
            paymentStatus?: "awaiting_payment" | "deposit_paid" | "paid_in_full";
            /** @enum {string} */
            fulfillmentStatus?: "awaiting_operations" | "confirmed";
            /** @description Server decision on whether payment and current services open Trip Mode. */
            tripModeAvailable?: boolean;
            currency?: string;
            totalMinor?: number;
            amountPaidMinor?: number;
            /** Format: date */
            balanceDueDate?: string | null;
            syntheticPricing?: boolean;
            mockPayment?: boolean;
        };
        StaffPaymentRefundRequest: {
            /** Format: uuid */
            bookingId: string;
            /** Format: uuid */
            paymentIntentId: string;
            amountMinor: number;
            reason: string;
            clientRequestKey: string;
        };
        StaffPaymentRefund: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            bookingId: string;
            /** Format: uuid */
            paymentIntentId: string;
            amountMinor: number;
            currency: string;
            clientRequestKey: string;
            provider: string;
            mock: boolean;
            reason: string;
            /** @enum {string} */
            status: "requested" | "succeeded" | "failed";
            providerRefundRef: string | null;
            succeededAt: string | null;
            failedAt: string | null;
            failureReason: string | null;
            requestedAt: string;
            /** Format: uuid */
            requestedBy: string;
        };
        StaffPaymentRefundLedger: {
            currency: string;
            amountPaidMinor: number;
            amountRefundedMinor: number;
            pendingRefundMinor: number;
            charges: {
                /** Format: uuid */
                id: string;
                purpose: string;
                amountMinor: number;
                currency: string;
                refundedMinor: number;
                pendingRefundMinor: number;
            }[];
            refunds: components["schemas"]["StaffPaymentRefund"][];
        };
        PhuketCheckoutOffer: {
            offerToken: string;
            /** Format: date-time */
            expiresAt: string;
            offerFingerprint: string;
            requiresAcceptance: boolean;
            payment: {
                [key: string]: unknown;
            };
        } & {
            [key: string]: unknown;
        };
        PhuketBookingPaymentView: {
            /** Format: uuid */
            bookingId: string;
            /** @enum {string} */
            paymentStatus: "awaiting_payment" | "deposit_paid" | "paid_in_full";
            /** @enum {string} */
            fulfillmentStatus: "awaiting_operations" | "confirmed";
            totalMinor: number;
            amountPaidMinor: number;
            remainingMinor?: number;
            /** Format: date */
            balanceDueDate?: string | null;
            canPayBalance?: boolean;
            mockPayment: boolean;
            syntheticPricing?: boolean;
        } & {
            [key: string]: unknown;
        };
        StaffDemoTripBookingList: {
            items: components["schemas"]["StaffDemoTripBooking"][];
        };
        DemoBookingServiceDocument: {
            available: boolean;
            fileName: string | null;
            contentType: string | null;
        };
        /** @description Three-letter IATA airport code, stored uppercase. */
        IataAirportCode: string;
        /**
         * @description Traveler views include confirmation details and documents only after staff
         *     confirm that service. `attentionNote` is the traveler-visible update when
         *     status is `needs_attention` (not an internal staff note).
         */
        DemoBookingService: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: "flights" | "domestic_flights" | "stay" | "activity" | "transfers";
            activitySlug: string | null;
            /** @description Set on accommodation (`stay`) rows to distinguish multiple overnight stays on one booking. Null for non-stay kinds. */
            lodgingSlug: string | null;
            /** @description Stable booked-service identity when the booking stores one, such as `combo-flight-outbound`, `combo-flight-domestic`, or `combo-flight-return`. Null for older grouped rows. Travelers can read this identity while confirmation details stay hidden. */
            serviceKey?: string | null;
            /** @enum {string} */
            status: "pending" | "confirmed" | "needs_attention";
            /**
             * @description Kind-specific confirmation fields. Confirmed flights and domestic
             *     flights may include optional IATA `departureAirport` and
             *     `arrivalAirport` codes. Older bookings without those codes remain
             *     valid.
             */
            details: {
                departureAirport?: components["schemas"]["IataAirportCode"];
                arrivalAirport?: components["schemas"]["IataAirportCode"];
            } & {
                [key: string]: unknown;
            };
            /**
             * @description Traveler-facing explanation when status is `needs_attention`.
             *     Shown in Trips. Never use this field for internal-only staff notes.
             */
            attentionNote: string | null;
            document: components["schemas"]["DemoBookingServiceDocument"];
            /** Format: date-time */
            confirmedAt: string | null;
            /**
             * @description True when this stay's booking was cancelled with the supplier and the
             *     service has not been confirmed again. `attentionNote` carries the
             *     traveler-facing explanation.
             */
            cancelled?: boolean;
        };
        UpdateDemoBookingServiceRequest: {
            /** @enum {string} */
            status: "pending" | "confirmed" | "needs_attention";
            /**
             * @description Required when confirming. Ignored when marking needs_attention.
             *     Flight confirmations accept optional IATA `departureAirport` and
             *     `arrivalAirport` codes.
             */
            details?: {
                departureAirport?: components["schemas"]["IataAirportCode"];
                arrivalAirport?: components["schemas"]["IataAirportCode"];
            } & {
                [key: string]: unknown;
            };
            /**
             * @description Required traveler-facing update when status is `needs_attention`.
             *     Cleared when the service returns to pending or confirmed.
             */
            attentionNote?: string | null;
        };
        BookingDocumentDownload: {
            /** Format: uri */
            url: string;
            expiresInSeconds: number;
            fileName: string;
            contentType: string;
        };
        /** @enum {string} */
        HotelBookingQueueStatus: "awaiting_hotel_booking" | "blocked_price_increase" | "awaiting_confirmation_reference" | "awaiting_traveler_acceptance" | "ready_to_confirm";
        HotelGuests: {
            adults: number;
            children: number;
        };
        HotelBookingQueue: {
            items: {
                /** Format: uuid */
                serviceId: string;
                /** Format: uuid */
                bookingId: string;
                title: string | null;
                propertyName: string;
                /** Format: date */
                checkIn: string;
                /** Format: date */
                checkOut: string;
                guests: components["schemas"]["HotelGuests"];
                /** @enum {string} */
                paymentStatus: "deposit_paid" | "paid_in_full";
                /** @enum {string} */
                serviceStatus: "pending" | "needs_attention";
                /** Format: date-time */
                bookedAt: string;
                queueStatus: components["schemas"]["HotelBookingQueueStatus"];
            }[];
        };
        /** @description What the traveler accepted at checkout, read only from the frozen booking snapshot. */
        AcceptedStayTerms: {
            propertyName: string;
            placeId: string | null;
            area: string | null;
            /** Format: date */
            checkIn: string;
            /** Format: date */
            checkOut: string;
            nights: number;
            guests: components["schemas"]["HotelGuests"];
            room: {
                /** @enum {string} */
                status: "not_promised";
                note: string;
            };
            meals: components["schemas"]["UnconfirmedStayTerm"];
            cancellation: components["schemas"]["UnconfirmedStayTerm"];
            acceptedTotal: components["schemas"]["MinorAmount"];
            /** Format: date-time */
            frozenAt: string | null;
        };
        UnconfirmedStayTerm: {
            /** @enum {string} */
            status: "never_confirmed" | "unknown" | "recorded";
            note: string;
        };
        StayQuoteTerm: {
            /** @enum {string} */
            status: "unknown" | "recorded";
            note: string | null;
        };
        TravelerStayQuote: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            draftId: string;
            revision: number;
            status: string;
            acceptedRevision: number | null;
            expired: boolean;
            /** @description The approved stay uses real Paymob checkout when true. */
            livePayment?: boolean;
            propertyName: string;
            /** Format: uuid */
            placeId: string;
            destinationSlug: string;
            /** Format: date */
            checkIn: string;
            /** Format: date */
            checkOut: string;
            guests: components["schemas"]["HotelGuests"];
            travelerTotal: components["schemas"]["MinorAmount"];
            includedTerms: components["schemas"]["StayQuoteTerm"];
            cancellationTerms: components["schemas"]["StayQuoteTerm"];
            room: {
                /** @enum {string} */
                status: "not_promised";
                note: string;
            };
            /** Format: date-time */
            expiresAt: string;
        };
        StaffStayQuote: components["schemas"]["TravelerStayQuote"] & {
            /** Format: uuid */
            travelerUserId: string;
            internalCost: components["schemas"]["MinorAmount"] | null;
            internalNotes: string | null;
            /** Format: uuid */
            issuedBy: string;
        };
        TravelerStayQuoteList: {
            items: components["schemas"]["TravelerStayQuote"][];
        };
        StaffStayQuoteList: {
            items: components["schemas"]["StaffStayQuote"][];
        };
        IssueStaffStayQuoteRequest: {
            /** Format: uuid */
            travelerUserId?: string;
            /** Format: email */
            travelerEmail?: string;
            /** Format: uuid */
            placeId: string;
            /** Format: date */
            checkIn: string;
            /** Format: date */
            checkOut: string;
            adults: number;
            children?: number;
            travelerTotalMinor: number;
            /** @enum {string} */
            currency: "EGP";
            includedTerms?: string | null;
            includedTermsUnknown: boolean;
            cancellationTerms?: string | null;
            cancellationTermsUnknown: boolean;
            /** Format: date-time */
            expiresAt: string;
            internalCostMinor?: number | null;
            internalCostCurrency?: string | null;
            internalNotes?: string | null;
        };
        ReviseStaffStayQuoteRequest: {
            expectedRevision: number;
            /** Format: date */
            checkIn: string;
            /** Format: date */
            checkOut: string;
            adults: number;
            children?: number;
            travelerTotalMinor: number;
            /** @enum {string} */
            currency: "EGP";
            includedTerms?: string | null;
            includedTermsUnknown: boolean;
            cancellationTerms?: string | null;
            cancellationTermsUnknown: boolean;
            /** Format: date-time */
            expiresAt: string;
            internalCostMinor?: number | null;
            internalCostCurrency?: string | null;
            internalNotes?: string | null;
        };
        AcceptStaffStayQuoteRequest: {
            revision: number;
        };
        MinorAmount: {
            currency: string;
            totalMinor: number;
        };
        HotelMaterialChange: {
            /** @enum {string} */
            term: "property" | "checkIn" | "checkOut" | "guests" | "travelerPrice" | "other";
            accepted: string | null;
            booked: string;
        };
        /** @enum {string} */
        HotelBookingChannel: "hotel_direct" | "hotel_extranet" | "bed_bank" | "online_travel_agency" | "travel_agent" | "other";
        RecordHotelReservationRequest: {
            bookingChannel: components["schemas"]["HotelBookingChannel"];
            /** @description Actual cost staff paid. Staff-only. */
            supplierCostMinor: number;
            supplierCurrency: string;
            confirmationReference?: string | null;
            /** @description Staff-only. */
            internalNotes?: string | null;
            /** @description False when the booked property is not the accepted one. */
            propertyMatches: boolean;
            /** @description Required when propertyMatches is false. The traveler sees this name in the changed-terms review. */
            bookedPropertyName?: string | null;
            /** Format: date-time */
            checkInAt: string;
            /** Format: date-time */
            checkOutAt: string;
            adults: number;
            /** @default 0 */
            children: number;
            room?: string | null;
            meals?: string | null;
            cancellationTerms?: string | null;
            /**
             * @description Extra amount the traveler would pay. Any increase blocks confirmation until HELM can collect it.
             * @default 0
             */
            travelerPriceIncreaseMinor: number;
            otherMaterialChange?: string | null;
        };
        HotelReservation: {
            /** Format: uuid */
            id: string;
            bookingChannel: components["schemas"]["HotelBookingChannel"];
            supplierCostMinor: number;
            supplierCurrency: string;
            confirmationReference: string | null;
            internalNotes: string | null;
            propertyMatches: boolean;
            /** @description The booked property when it is not the accepted one. */
            propertyName: string | null;
            /**
             * Format: uuid
             * @description The cancelled reservation this replacement follows.
             */
            replacesReservationId: string | null;
            /** Format: date-time */
            checkInAt: string;
            /** Format: date-time */
            checkOutAt: string;
            adults: number;
            children: number;
            room: string | null;
            meals: string | null;
            cancellationTerms: string | null;
            travelerPriceIncreaseMinor: number;
            otherMaterialChange: string | null;
            materialChanges: components["schemas"]["HotelMaterialChange"][];
            termsVersion: string;
            travelerAcceptedVersion: string | null;
            travelerAcceptedAt: string | null;
            /** @enum {string} */
            status: "open" | "confirmed" | "cancelled";
            confirmedAt: string | null;
            /** Format: uuid */
            confirmedBy: string | null;
            cancelledAt: string | null;
            /** Format: uuid */
            cancelledBy: string | null;
            /** @description Staff-only. */
            cancellationReason: string | null;
            cancelledVoucherFileName: string | null;
            /** Format: uuid */
            recordedBy: string;
            /** Format: uuid */
            updatedBy: string;
            createdAt: string;
            updatedAt: string;
            /** @description Supplier cost minus the accepted stay cost line, when both use the same currency. Staff-only. */
            internalCostDifferenceMinor: number | null;
        };
        HotelBookingDetail: {
            /** Format: uuid */
            serviceId: string;
            /** Format: uuid */
            bookingId: string;
            title: string | null;
            /** @enum {string} */
            bookingKind: "bali_stay_mock";
            /** @enum {string} */
            paymentStatus: "deposit_paid" | "paid_in_full";
            /** @enum {string} */
            serviceStatus: "pending" | "confirmed" | "needs_attention";
            /** Format: date-time */
            bookedAt: string;
            acceptedTerms: components["schemas"]["AcceptedStayTerms"];
            /** @description The accepted stay cost line from the frozen quote. Staff-only. */
            acceptedStayCost: components["schemas"]["MinorAmount"] | null;
            /** @description The live reservation. Null after cancellation until staff record a replacement. */
            reservation: components["schemas"]["HotelReservation"] | null;
            /** @description Cancelled reservations kept as history, oldest first. Staff-only. */
            cancelledReservations: components["schemas"]["HotelReservation"][];
            voucher: {
                available: boolean;
                fileName: string | null;
                contentType: string | null;
                byteSize: number | null;
            };
            queueStatus: components["schemas"]["HotelBookingQueueStatus"] | null;
            canConfirm: boolean;
            canCancel: boolean;
            blockers: string[];
            /** @description Confirmed flights, transfers, or activities whose booked times no longer fit the booked hotel dates, in Bali time. They are never moved automatically; staff review them. Staff-only. */
            scheduleConflicts: string[];
        };
        /** @description Traveler view of hotel changes. Never includes supplier cost, booking channel, or internal notes. */
        HotelChange: {
            /** @enum {string} */
            status: "none" | "awaiting_acceptance" | "accepted";
            version: string | null;
            changes: components["schemas"]["HotelMaterialChange"][];
            bookedTerms: {
                room: string | null;
                meals: string | null;
                cancellationTerms: string | null;
            } | null;
            newTotal: components["schemas"]["MinorAmount"] | null;
        };
        DemoTripBookingList: {
            items: components["schemas"]["DemoTripBooking"][];
        };
        /** @enum {string} */
        SupportSenderRole: "traveler" | "staff";
        SupportMessage: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            threadId: string;
            /** Format: uuid */
            senderUserId: string;
            senderRole: components["schemas"]["SupportSenderRole"];
            /** @description Display label for the sender (email when available). */
            senderLabel: string;
            body: string;
            /** Format: date-time */
            createdAt: string;
        };
        SupportThreadSummary: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            bookingId: string;
            bookingTitle: string | null;
            /** @description Booking reference shown to travelers (the booking UUID in v1). */
            bookingReference: string;
            /** Format: uuid */
            travelerUserId: string;
            travelerLabel: string;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** Format: date-time */
            lastMessageAt: string | null;
            lastMessagePreview: string | null;
            travelerHasUnread: boolean;
            staffHasUnread: boolean;
            messageCount: number;
        };
        SupportThreadDetail: components["schemas"]["SupportThreadSummary"] & {
            messages: components["schemas"]["SupportMessage"][];
        };
        SupportThreadList: {
            items: components["schemas"]["SupportThreadSummary"][];
        };
        PostSupportMessageRequest: {
            body: string;
            /** @description Client idempotency key for safe send retries. */
            clientRequestKey: string;
        };
        TripDraftQuoteLodgingLineItem: {
            overnightStopId: string;
            lodgingSlug: string;
            propertyName: string;
            fromNight: number;
            toNight: number;
            nights: number;
            amountEgp: number;
            areaLabel?: string;
            /** Format: date */
            checkInDate?: string | null;
            /** Format: date */
            checkOutDate?: string | null;
        };
        TripDraftQuote: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            draftId: string;
            /** @enum {string} */
            currency: "EGP";
            /** @enum {string} */
            source: "demo";
            rateVersion: string;
            travelerCount: number;
            nights: number;
            flightTotalEgp: number;
            lodgingTotalEgp: number;
            activitiesTotalEgp: number;
            transferTotalEgp: number;
            totalEgp: number;
            /** @description Per-stay lodging lines when priced. lodgingTotalEgp equals the sum. Omitted on older quote snapshots that only stored category totals. */
            lodgingLineItems?: components["schemas"]["TripDraftQuoteLodgingLineItem"][];
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            expiresAt: string;
        };
        TripDraftItineraryItem: {
            /** Format: uuid */
            id: string;
            /** @description 1-based order within the parent day */
            position: number;
            title: string | null;
            notes: string | null;
        };
        TripDraftItineraryDay: {
            /** Format: uuid */
            id: string;
            /** @description 1-based order within the parent draft */
            position: number;
            label: string | null;
            items: components["schemas"]["TripDraftItineraryItem"][];
        };
        TripDraftItineraryResponse: {
            /** @description Days ordered by ascending position */
            days: components["schemas"]["TripDraftItineraryDay"][];
        };
        /** @enum {string} */
        AppRole: "customer" | "operator" | "administrator" | "super-administrator";
        /** @enum {string} */
        LifecycleStatus: "draft" | "pending_verification" | "quality_hold" | "verified" | "approved" | "published" | "rejected" | "archived";
        /** @enum {string} */
        PlaceCategory: "accommodation" | "restaurant" | "cafe" | "bar" | "beach_club" | "attraction" | "activity" | "nightlife" | "transport";
        /**
         * @description Traveler-facing catalog cover. URL is server-resolved for a public
         *     cover that is eligible for traveler display. The URL expires and can be
         *     refreshed by fetching the catalog again. Never includes service credentials.
         */
        CatalogCoverPublic: {
            /** Format: uri */
            url: string;
            altTextEn?: string;
            altTextAr?: string;
        };
        /** @description Traveler-facing destination cover. Alias of CatalogCoverPublic. */
        DestinationCoverPublic: components["schemas"]["CatalogCoverPublic"];
        /** @description Traveler-facing place cover. Alias of CatalogCoverPublic. */
        PlaceCoverPublic: components["schemas"]["CatalogCoverPublic"];
        /** @description Traveler-facing package cover. Alias of CatalogCoverPublic. */
        PackageCoverPublic: components["schemas"]["CatalogCoverPublic"];
        UpdateDestinationCoverAltRequest: {
            altTextEn: string;
            altTextAr?: string | null;
        };
        DestinationPublic: {
            /** Format: uuid */
            id: string;
            slug: string;
            nameEn: string;
            nameAr: string;
            summaryEn?: string;
            summaryAr?: string;
            countryCode: string;
            /** Format: uuid */
            cityId?: string;
            timezone?: string;
            latitude?: number;
            longitude?: number;
            isFeatured?: boolean;
            tags?: string[];
            /** @description Present only when an active public cover exists */
            cover?: components["schemas"]["DestinationCoverPublic"];
            /** @enum {string} */
            status: "published";
            /** Format: date-time */
            publishedAt?: string;
            /** Format: date-time */
            updatedAt?: string;
        };
        UpdatePlaceCoverAltRequest: {
            altTextEn: string;
            altTextAr?: string | null;
        };
        UpdatePackageCoverAltRequest: {
            altTextEn: string;
            altTextAr?: string | null;
        };
        DestinationListResponse: {
            items: components["schemas"]["DestinationPublic"][];
            total: number;
            limit: number;
            offset: number;
        };
        PlacePublic: {
            /** Format: uuid */
            id: string;
            slug: string;
            nameEn: string;
            nameAr: string;
            category: components["schemas"]["PlaceCategory"];
            subcategory?: string;
            shortDescriptionEn?: string;
            shortDescriptionAr?: string;
            descriptionEn?: string;
            descriptionAr?: string;
            /** Format: uuid */
            destinationId?: string;
            destinationSlug?: string;
            countryCode?: string;
            /** Format: uuid */
            cityId?: string;
            /** Format: uuid */
            areaId?: string;
            latitude?: number;
            longitude?: number;
            addressText?: string;
            websiteUrl?: string;
            priceLevel?: number;
            ratingValue?: number;
            ratingScale?: number;
            ratingSource?: string;
            reviewCount?: number;
            /** Format: date-time */
            ratingObservedAt?: string;
            isFeatured?: boolean;
            /** @enum {string} */
            status: "published";
            /**
             * @description Present only when an active public cover exists. Resolved URL + alt
             *     text only — never storage bucket/path.
             */
            cover?: components["schemas"]["PlaceCoverPublic"];
            /** @description Active public tag slugs (detail responses only; list may omit) */
            tags?: string[];
            /**
             * @description Present on place detail responses only. Legacy staff-oriented refs
             *     (bucket/path). Traveler UIs should prefer `cover`.
             */
            media?: components["schemas"]["PublicMediaRef"][];
            /**
             * @description Category-specific public detail object for the place detail route only.
             *     `null` when no detail row exists. List endpoints omit this field.
             *     Discriminated by `type`: accommodation | dining | attraction | activity | nightlife | transport.
             */
            details?: (components["schemas"]["PlaceAccommodationDetails"] | components["schemas"]["PlaceDiningDetails"] | components["schemas"]["PlaceAttractionDetails"] | components["schemas"]["PlaceActivityDetails"] | components["schemas"]["PlaceNightlifeDetails"] | components["schemas"]["PlaceTransportDetails"]) | null;
            /** Format: date-time */
            updatedAt?: string;
        };
        PlaceAccommodationDetails: {
            /** @enum {string} */
            type: "accommodation";
            accommodationType?: string;
            starRating?: number | null;
            amenities?: string[];
            roomFeatures?: string[];
            checkInTime?: string | null;
            checkOutTime?: string | null;
        };
        PlaceDiningDetails: {
            /** @enum {string} */
            type: "dining";
            cuisineTypes?: string[];
            mealTypes?: string[];
            dietaryOptions?: string[];
            openingHours?: {
                [key: string]: unknown;
            };
        };
        PlaceAttractionDetails: {
            /** @enum {string} */
            type: "attraction";
            attractionType?: string;
            typicalDurationMinutes?: number | null;
            bookingRequired?: boolean | null;
            suitableFor?: string[];
            seasonalNotes?: string | null;
        };
        PlaceActivityDetails: {
            /** @enum {string} */
            type: "activity";
            activityType?: string;
            typicalDurationMinutes?: number | null;
            bookingRequired?: boolean | null;
            suitableFor?: string[];
            seasonalAvailability?: string | null;
        };
        PlaceNightlifeDetails: {
            /** @enum {string} */
            type: "nightlife";
            venueType?: string;
            musicGenres?: string[];
            ageRestriction?: number | null;
            eventNotes?: string | null;
        };
        PlaceTransportDetails: {
            /** @enum {string} */
            type: "transport";
            transportType?: string;
            serviceNotes?: string | null;
        };
        PlaceListResponse: {
            items: components["schemas"]["PlacePublic"][];
            total: number;
            limit: number;
            offset: number;
        };
        PublicMediaRef: {
            /** Format: uuid */
            id: string;
            storageBucket: string;
            storagePath: string;
            altTextEn?: string;
            altTextAr?: string;
            attribution?: string;
            sortOrder?: number;
            isCover?: boolean;
        };
        CategoryListResponse: {
            items: {
                id: string;
                labelEn: string;
                labelAr: string;
                categories: string[];
                subcategories: string[];
            }[];
        };
        TagListResponse: {
            items: {
                /** Format: uuid */
                id: string;
                slug: string;
                nameEn: string;
                nameAr: string;
                category?: string | null;
                isActive?: boolean;
            }[];
        };
        CreateEnrichmentPermissionRequest: {
            /** Format: uuid */
            sourceId?: string;
            /** @enum {string} */
            sourceType?: "official_website" | "hotel_website" | "booking_platform" | "maps_listing" | "manual_research" | "direct_confirmation" | "partner_feed" | "other";
            sourceName?: string;
            sourceUrl?: string | null;
            approvalReference: string;
            /** Format: date-time */
            validUntil?: string | null;
            /** Format: date-time */
            retentionUntil: string;
            attribution?: string | null;
            /** @default false */
            allowRetrieve: boolean;
            /** @default false */
            allowRetain: boolean;
            /** @default false */
            allowModelProcessing: boolean;
            /** @default false */
            allowTravelerDisplay: boolean;
            notes?: string | null;
        };
        EnrichmentPermission: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            sourceId: string | null;
            permissionVersion: number;
            approvalReference?: string;
            allowModelProcessing?: boolean;
            allowTravelerDisplay?: boolean;
            /** Format: date-time */
            revokedAt?: string | null;
        };
        CreateEnrichmentExcerptRequest: {
            /** Format: uuid */
            sourceId: string;
            /** Format: uuid */
            permissionId: string;
            localEvidenceId: string;
            excerptText: string;
            fieldHints?: string[];
            /**
             * Format: uuid
             * @description Canonical place id this excerpt may support
             */
            entityId?: string;
        };
        EnrichmentExcerpt: {
            /** Format: uuid */
            id: string;
            excerptSha256: string;
            localEvidenceId: string;
            /** Format: uuid */
            permissionId: string;
            /** Format: uuid */
            sourceId?: string;
            /** Format: date-time */
            purgedAt?: string | null;
            /** Format: uuid */
            entityId?: string | null;
        };
        StartEnrichmentJobRequest: {
            /** Format: uuid */
            intakeRowId: string;
            excerptIds: string[];
        };
        EnrichmentJobReview: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            intakeRowId: string;
            /** @enum {string} */
            entityType: "place";
            /** Format: uuid */
            entityId: string;
            /** @enum {string} */
            status: "queued" | "running" | "succeeded" | "failed" | "needs_review" | "cancelled";
            attemptCount?: number;
            maxAttempts?: number;
            fingerprint?: string;
            contractVersion?: string;
            baseContentRevision?: number;
            currentContentRevision?: number;
            errorCode?: string | null;
            errorMessage?: string | null;
            /** Format: uuid */
            outcomeRevisionId?: string | null;
            /** Format: uuid */
            priorRevisionId?: string | null;
            priorRevision?: {
                [key: string]: unknown;
            } | null;
            outcomeRevision?: {
                [key: string]: unknown;
            } | null;
            protectedFields?: string[];
            resultSummary?: {
                [key: string]: unknown;
            };
            currentValues?: {
                [key: string]: unknown;
            };
            nextActions?: {
                [key: string]: unknown;
            };
            reviewState?: string;
            message?: string;
            problems?: string[];
            job?: unknown;
        };
        CreateCatalogRevisionRequest: {
            /** @enum {string} */
            entity: "place" | "destination" | "experience";
            /** Format: uuid */
            entityId: string;
            proposedFields: {
                [key: string]: unknown;
            };
        };
        CatalogRevision: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            placeId?: string | null;
            /** Format: uuid */
            destinationId?: string | null;
            /** Format: uuid */
            experienceId?: string | null;
            revisionNo: number;
            baseContentRevision: number;
            /** @enum {string} */
            status: "draft" | "pending_review" | "approved" | "rejected" | "superseded" | "stale";
            proposedFields: {
                [key: string]: unknown;
            };
            appliedContentRevision?: number | null;
            appliedResult?: {
                [key: string]: unknown;
            } | null;
        };
        CatalogRevisionListResponse: {
            items: components["schemas"]["CatalogRevision"][];
        };
        CatalogRevisionApproveResult: {
            revision?: components["schemas"]["CatalogRevision"];
            appliedResult: {
                [key: string]: unknown;
            };
            idempotent: boolean;
        };
        CreateCatalogFieldEvidenceRequest: {
            fieldKey: string;
            /** @enum {string} */
            classification: "reported_fact" | "verified_fact" | "administrator_value" | "ai_editorial" | "modelled_estimate";
            extractionMethod: string;
            /** Format: uuid */
            sourceId?: string;
            approvedReference?: string;
        };
        CatalogFieldEvidence: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            revisionId: string;
            fieldKey: string;
            classification: string;
            extractionMethod: string;
            /** Format: uuid */
            sourceId?: string | null;
            approvedReference?: string | null;
        };
        ProtectCatalogFieldRequest: {
            /** @enum {string} */
            entity: "place" | "destination" | "experience";
            /** Format: uuid */
            entityId: string;
            fieldKey: string;
        };
        ReleaseCatalogFieldRequest: components["schemas"]["ProtectCatalogFieldRequest"] & {
            releaseReason: string;
        };
        CatalogProtectedField: {
            /** Format: uuid */
            id: string;
            fieldKey: string;
            protected: boolean;
        };
        CreateCatalogExperienceRequest: {
            slug: string;
            nameEn: string;
            nameAr: string;
            /** Format: uuid */
            offeringPlaceId?: string | null;
        };
        CatalogExperience: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            venuePlaceId: string;
            /** Format: uuid */
            offeringPlaceId?: string | null;
            slug: string;
            nameEn: string;
            nameAr: string;
            lifecycleStatus: string;
            contentRevision: number;
        };
        CreatePlaceRequest: {
            /** Format: uuid */
            destinationId: string;
            category: components["schemas"]["PlaceCategory"];
            subcategory?: string;
            slug: string;
            nameEn: string;
            nameAr: string;
            shortDescriptionEn?: string;
            descriptionEn?: string;
            externalKey?: string;
        };
        /**
         * @description Creates a destination in draft only. Do not include lifecycleStatus —
         *     the server always sets draft regardless of actor.
         */
        CreateDestinationRequest: {
            slug: string;
            nameEn: string;
            nameAr: string;
            shortDescriptionEn?: string;
            shortDescriptionAr?: string;
            summaryEn?: string;
            summaryAr?: string;
            descriptionEn?: string;
            descriptionAr?: string;
            /** @description Must resolve to an existing geo.countries row */
            countryCode: string;
            /**
             * Format: uuid
             * @description Optional; when set must belong to the same countryCode
             */
            cityId?: string | null;
            /**
             * Format: uuid
             * @description Optional parent destination; cycles are rejected
             */
            parentId?: string | null;
            timezone?: string;
            latitude?: number | null;
            longitude?: number | null;
            addressText?: string;
            /** Format: uri */
            websiteUrl?: string;
            /** @default false */
            isFeatured: boolean;
            externalKey?: string;
            /** @description Initial tags (optional); subsequent form edits use PUT replace */
            tagSlugs?: string[];
        };
        /**
         * @description Partial update. Slug changes are allowed only before publication.
         *     Published slugs are immutable through this request.
         */
        UpdateDestinationRequest: {
            /**
             * @description If the destination is published, including this field is a validation
             *     error (HTTP 400). Published slug changes require the separate audited
             *     redirect/alias operation (not this endpoint).
             */
            slug?: string;
            nameEn?: string;
            nameAr?: string;
            shortDescriptionEn?: string | null;
            shortDescriptionAr?: string | null;
            summaryEn?: string | null;
            summaryAr?: string | null;
            descriptionEn?: string | null;
            descriptionAr?: string | null;
            countryCode?: string;
            /** Format: uuid */
            cityId?: string | null;
            /** Format: uuid */
            parentId?: string | null;
            timezone?: string | null;
            latitude?: number | null;
            longitude?: number | null;
            addressText?: string | null;
            /** Format: uri */
            websiteUrl?: string | null;
            isFeatured?: boolean;
            externalKey?: string | null;
        };
        ReplaceDestinationTagsRequest: {
            /** @description Full replacement set of active tag slugs (may be empty) */
            tagSlugs: string[];
        };
        DestinationProvenance: {
            /** Format: uuid */
            id: string;
            sourceType: string;
            name: string;
            url?: string | null;
            referenceCode?: string | null;
            notes?: string | null;
            /** Format: date-time */
            collectedAt?: string | null;
            verificationStatus?: string | null;
            confidence?: number | null;
        };
        /** @description Staff destination view (includes unpublished and internal workflow fields) */
        DestinationAdmin: {
            /** Format: uuid */
            id: string;
            slug: string;
            nameEn: string;
            nameAr: string;
            shortDescriptionEn?: string | null;
            shortDescriptionAr?: string | null;
            summaryEn?: string | null;
            summaryAr?: string | null;
            descriptionEn?: string | null;
            descriptionAr?: string | null;
            countryCode: string;
            /** Format: uuid */
            cityId?: string | null;
            /** Format: uuid */
            parentId?: string | null;
            timezone?: string | null;
            latitude?: number | null;
            longitude?: number | null;
            addressText?: string | null;
            websiteUrl?: string | null;
            isFeatured?: boolean;
            externalKey?: string | null;
            lifecycleStatus: components["schemas"]["LifecycleStatus"];
            /** Format: uuid */
            verifiedBy?: string | null;
            /** Format: date-time */
            verifiedAt?: string | null;
            /** Format: uuid */
            approvedBy?: string | null;
            /** Format: date-time */
            approvedAt?: string | null;
            /** Format: uuid */
            rejectedBy?: string | null;
            /** Format: date-time */
            rejectedAt?: string | null;
            rejectionReason?: string | null;
            /** Format: date-time */
            archivedAt?: string | null;
            /** Format: date-time */
            publishedAt?: string | null;
            /** Format: date-time */
            createdAt?: string;
            /** Format: date-time */
            updatedAt?: string;
            tags?: {
                /** Format: uuid */
                id?: string;
                slug: string;
                nameEn: string;
                nameAr: string;
            }[];
            sources?: components["schemas"]["DestinationProvenance"][];
            /** @description Active media references for staff views. */
            media?: components["schemas"]["PublicMediaRef"][];
            /**
             * Format: uri
             * @description Short-lived signed URL for the active destination cover in staff views.
             */
            coverPreviewUrl?: string;
        };
        DestinationAdminListResponse: {
            items: components["schemas"]["DestinationAdmin"][];
            total: number;
            limit: number;
            offset: number;
        };
        /** @enum {string} */
        CountryMediaRole: "portrait" | "hero" | "cover";
        /**
         * @default shared
         * @enum {string}
         */
        CountryMediaPlatform: "shared" | "web" | "mobile";
        /**
         * @description Traveler-facing country media. URL is server-resolved for a public asset
         *     eligible for traveler display. The URL expires at `expiresAt`; refresh by
         *     fetching the country/geo endpoint again. Never includes service credentials.
         */
        CatalogCountryMediaPublic: {
            /** Format: uri */
            url: string;
            /** Format: date-time */
            expiresAt: string;
            altTextEn?: string;
            altTextAr?: string;
        };
        CountryMediaPublicMap: {
            portrait?: components["schemas"]["CatalogCountryMediaPublic"];
            hero?: components["schemas"]["CatalogCountryMediaPublic"];
            cover?: components["schemas"]["CatalogCountryMediaPublic"];
        };
        UpdateCountryMediaMetadataRequest: {
            altTextEn: string;
            altTextAr?: string | null;
            attribution?: string | null;
            /** Format: uri */
            sourceUrl?: string | null;
        };
        CountryMediaStaffSlot: {
            role: components["schemas"]["CountryMediaRole"];
            platform: components["schemas"]["CountryMediaPlatform"];
            /** Format: uuid */
            mediaId: string;
            storageBucket: string;
            storagePath: string;
            altTextEn?: string | null;
            altTextAr?: string | null;
            attribution?: string | null;
            sourceUrl?: string | null;
            /** Format: uri */
            previewUrl?: string;
            /** Format: date-time */
            expiresAt?: string;
        };
        CountryAdmin: {
            code: string;
            nameEn: string;
            nameAr?: string | null;
            defaultCurrency?: string | null;
            phoneCode?: string | null;
            isActive: boolean;
            media: components["schemas"]["CountryMediaStaffSlot"][];
            slots?: {
                role: components["schemas"]["CountryMediaRole"];
                platform: components["schemas"]["CountryMediaPlatform"];
                present: boolean;
            }[];
        };
        GeoCountry: {
            code: string;
            nameEn: string;
            nameAr?: string | null;
            defaultCurrency?: string | null;
            phoneCode?: string | null;
            isActive: boolean;
            media?: components["schemas"]["CountryMediaPublicMap"];
        };
        GeoCountryListResponse: {
            items: components["schemas"]["GeoCountry"][];
            total: number;
            limit: number;
            offset: number;
        };
        GeoCity: {
            /** Format: uuid */
            id: string;
            countryCode: string;
            /** Format: uuid */
            regionId?: string | null;
            slug: string;
            nameEn: string;
            nameAr?: string | null;
            timezone?: string | null;
            latitude?: number | null;
            longitude?: number | null;
            isActive: boolean;
        };
        GeoCityListResponse: {
            items: components["schemas"]["GeoCity"][];
            total: number;
            limit: number;
            offset: number;
        };
        AuditEvent: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            actorUserId?: string | null;
            action: string;
            entityType: string;
            /** Format: uuid */
            entityId?: string | null;
            before?: {
                [key: string]: unknown;
            } | null;
            after?: {
                [key: string]: unknown;
            } | null;
            /** Format: date-time */
            createdAt: string;
        };
        AuditEventListResponse: {
            items: components["schemas"]["AuditEvent"][];
            total: number;
            limit: number;
            offset: number;
        };
        PlaceAdminSummary: {
            /** Format: uuid */
            id: string;
            slug: string;
            lifecycleStatus: components["schemas"]["LifecycleStatus"];
        };
        BaliCatalogIdentityExport: {
            /** @enum {string} */
            scope: "bali";
            /** Format: date-time */
            exportedAt: string;
            statusesVisible: components["schemas"]["LifecycleStatus"][];
            destinations: components["schemas"]["BaliCatalogIdentityDestination"][];
            places: components["schemas"]["BaliCatalogIdentityPlace"][];
            identityMappings: components["schemas"]["BaliCatalogIdentityMapping"][];
        };
        BaliCatalogIdentityDestination: {
            /** Format: uuid */
            id: string;
            externalKey?: string | null;
            slug: string;
            nameEn: string;
            nameAr: string;
            aliases: string[];
            lifecycleStatus: components["schemas"]["LifecycleStatus"];
            /** Format: uuid */
            parentId?: string | null;
            countryCode: string;
            addressText?: string | null;
            latitude?: number | null;
            longitude?: number | null;
            websiteUrl?: string | null;
            websiteDomain?: string | null;
            mappingKeys: string[];
        };
        BaliCatalogIdentityPlace: {
            /** Format: uuid */
            id: string;
            externalKey?: string | null;
            slug: string;
            nameEn: string;
            nameAr: string;
            aliases: string[];
            lifecycleStatus: components["schemas"]["LifecycleStatus"];
            /** Format: uuid */
            destinationId: string;
            destinationSlug: string;
            addressText?: string | null;
            latitude?: number | null;
            longitude?: number | null;
            websiteUrl?: string | null;
            websiteDomain?: string | null;
            bookingUrls?: string[];
            bookingDomains?: string[];
            mappingKeys: string[];
        };
        BaliCatalogIdentityMapping: {
            mappingKey: string;
            /** Format: uuid */
            placeId?: string | null;
            /** Format: uuid */
            destinationId?: string | null;
            supplierCode?: string | null;
            approved: boolean;
        };
        PlaceAdmin: {
            /** Format: uuid */
            id: string;
            slug: string;
            nameEn: string;
            nameAr: string;
            category: components["schemas"]["PlaceCategory"];
            subcategory?: string;
            shortDescriptionEn?: string;
            shortDescriptionAr?: string;
            /** Format: uuid */
            destinationId?: string;
            destinationSlug?: string;
            countryCode?: string;
            lifecycleStatus: components["schemas"]["LifecycleStatus"];
            /** Format: date-time */
            publishedAt?: string | null;
            /** Format: date-time */
            updatedAt?: string;
            /** @description Active media references for staff hydrate (bucket/path allowed) */
            media?: components["schemas"]["PublicMediaRef"][];
            /**
             * Format: uri
             * @description Short-lived signed URL for the active place cover in staff views.
             */
            coverPreviewUrl?: string;
        };
        LifecycleTransitionRequest: {
            to: components["schemas"]["LifecycleStatus"];
            /** @description Required when transitioning to rejected */
            rejectionReason?: string;
        };
        CatalogImportRequest: {
            /** @default true */
            dryRun: boolean;
            /** @description Canonical helm.catalog.import.v1 document */
            payload: {
                [key: string]: unknown;
            };
        };
        /** @enum {string} */
        CatalogIntakeRowDecision: "ready_to_create" | "matched" | "skipped" | "conflicting" | "requires_review";
        /** @enum {string} */
        CatalogIntakeRowOutcome: "created" | "skipped" | "matched_unchanged" | "revision_created" | "failed" | "blocked";
        CatalogIntakeRowResolution: {
            rowNumber: number;
            /** @enum {string} */
            action: "create" | "skip" | "leave_matched" | "propose_revision";
            nameAr?: string;
            category?: string;
            destinationSlug?: string;
            /** Format: uuid */
            matchPlaceId?: string;
            proposedFields?: {
                [key: string]: unknown;
            };
        };
        CatalogIntakeApplyRequest: {
            sourceLabel?: string;
            rowResolutions?: components["schemas"]["CatalogIntakeRowResolution"][];
        };
        CatalogIntakeRowView: {
            /** Format: uuid */
            id?: string;
            rowNumber: number;
            inventoryName: string;
            externalKey: string;
            externalKeyGenerated?: boolean;
            decision: components["schemas"]["CatalogIntakeRowDecision"];
            /** Format: uuid */
            matchPlaceId?: string | null;
            /** Format: uuid */
            matchDestinationId?: string | null;
            matchCandidates?: {
                [key: string]: unknown;
            }[];
            reviewIssues?: {
                [key: string]: unknown;
            }[];
            resolved?: {
                [key: string]: unknown;
            };
            originalInput?: {
                [key: string]: unknown;
            };
            staffAction?: string | null;
            outcome?: components["schemas"]["CatalogIntakeRowOutcome"];
            /** Format: uuid */
            outcomeEntityId?: string | null;
            /** Format: uuid */
            outcomeRevisionId?: string | null;
            outcomeError?: string | null;
        };
        CatalogIntakeDryRunResult: {
            dryRun: boolean;
            /** Format: uuid */
            importRunId: string;
            /** Format: uuid */
            batchId: string;
            status: components["schemas"]["CatalogImportRunStatus"];
            kind?: string;
            /** @enum {string} */
            format?: "csv" | "xlsx";
            rowsInPayload?: number;
            sourceRowsInPayload?: number;
            decisionCounts?: {
                [key: string]: unknown;
            };
            rows: components["schemas"]["CatalogIntakeRowView"][];
            errors?: {
                path?: string;
                message?: string;
            }[];
        };
        CatalogIntakeBatchDetail: {
            batch: {
                [key: string]: unknown;
            };
            rows: components["schemas"]["CatalogIntakeRowView"][];
        };
        CatalogIntakeApplyResult: {
            dryRun: boolean;
            /** Format: uuid */
            batchId: string;
            /** Format: uuid */
            importRunId: string;
            /** Format: uuid */
            parentImportRunId?: string;
            status: components["schemas"]["CatalogImportRunStatus"];
            replay?: boolean;
            created?: number;
            skipped?: number;
            matchedUnchanged?: number;
            revisionCreated?: number;
            failed?: number;
            blocked?: number;
            rows: components["schemas"]["CatalogIntakeRowView"][];
        };
        /**
         * @description Persisted import-run lifecycle (catalog.import_runs.status).
         *     completed = no row-level errors; partial = dry-run with preview errors (legacy runs: apply with some successes);
         *     failed = apply with errors, rolled back with zero destination/place mutations.
         * @enum {string}
         */
        CatalogImportRunStatus: "completed" | "partial" | "failed";
        CatalogImportResult: {
            dryRun: boolean;
            /** Format: uuid */
            importRunId: string;
            /** @description Optional for backward compatibility; mirrors persisted import_runs.status */
            status?: components["schemas"]["CatalogImportRunStatus"];
            placesInPayload?: number;
            destinationsInPayload?: number;
            destinationsWouldCreate?: number;
            destinationsWouldUpdate?: number;
            destinationsWouldSkip?: number;
            placesWouldCreate?: number;
            placesWouldUpdate?: number;
            placesWouldSkip?: number;
            destinationsCreated?: number;
            destinationsUpdated?: number;
            destinationsSkipped?: number;
            placesCreated?: number;
            placesUpdated?: number;
            placesSkipped?: number;
            /** @description Aggregate destinations+places would-create (dry-run) */
            wouldCreate?: number;
            wouldUpdate?: number;
            wouldSkip?: number;
            /** @description Aggregate destinations+places created */
            created?: number;
            updated?: number;
            skipped?: number;
            /**
             * @description Apply only. True when any row failed; the whole payload was rolled back and every
             *     created/updated/skipped count is zero. `errors` lists each failing row.
             */
            rolledBack?: boolean;
            /**
             * @description Row-level problems. `path` names the failing row (for example `places.2`); `message` is an
             *     actionable validation or identity-conflict reason and never contains SQL or database details.
             */
            errors?: {
                path?: string;
                message?: string;
            }[];
        };
        /** @description Useful counts extracted from import_runs.summary (shape varies dry-run vs apply) */
        CatalogImportRunSummaryCounts: {
            destinationsInPayload?: number;
            placesInPayload?: number;
            destinationsWouldCreate?: number;
            destinationsWouldUpdate?: number;
            destinationsWouldSkip?: number;
            placesWouldCreate?: number;
            placesWouldUpdate?: number;
            placesWouldSkip?: number;
            destinationsCreated?: number;
            destinationsUpdated?: number;
            destinationsSkipped?: number;
            placesCreated?: number;
            placesUpdated?: number;
            placesSkipped?: number;
            wouldCreate?: number;
            wouldUpdate?: number;
            wouldSkip?: number;
            created?: number;
            updated?: number;
            skipped?: number;
        } & {
            [key: string]: unknown;
        };
        CatalogImportRunListItem: {
            /** Format: uuid */
            id: string;
            dryRun: boolean;
            status: components["schemas"]["CatalogImportRunStatus"];
            sourceLabel?: string | null;
            /** Format: uuid */
            actorUserId?: string | null;
            /** Format: date-time */
            createdAt: string;
            errorCount: number;
            summary: components["schemas"]["CatalogImportRunSummaryCounts"];
        };
        CatalogImportRunListResponse: {
            items: components["schemas"]["CatalogImportRunListItem"][];
            /** @description Total rows matching filters (not a global unfiltered aggregate unless filters omitted) */
            total: number;
            limit: number;
            offset: number;
        };
        CatalogImportRunDetail: components["schemas"]["CatalogImportRunListItem"] & {
            errors: {
                path?: string;
                message?: string;
            }[];
        };
        /** @enum {string} */
        PackagePublishStatus: "unpublished" | "published";
        PackagePublic: {
            /** Format: uuid */
            id: string;
            slug: string;
            titleEn: string;
            titleAr: string;
            summaryEn: string | null;
            summaryAr: string | null;
            durationDays: number;
            destinationSlug: string;
            /** @description Validated trip_preview v1 or legacy ubud_trip_preview v1 JSON for Customize in Build */
            content: {
                [key: string]: unknown;
            };
            /** @description Present only when an active public cover exists for a published package */
            cover?: components["schemas"]["PackageCoverPublic"];
        };
        PackagePublicListResponse: {
            items: components["schemas"]["PackagePublic"][];
        };
        PackageAdmin: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            destinationId: string;
            destinationSlug: string;
            slug: string;
            titleEn: string;
            titleAr: string;
            summaryEn: string | null;
            summaryAr: string | null;
            durationDays: number;
            publishStatus: components["schemas"]["PackagePublishStatus"];
            marketCode: string;
            content: {
                [key: string]: unknown;
            } | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description Active media references for staff hydrate (bucket/path allowed) */
            media?: components["schemas"]["PublicMediaRef"][];
            /**
             * Format: uri
             * @description Short-lived signed URL for the active package cover in staff views.
             */
            coverPreviewUrl?: string;
        };
        PackageAdminListResponse: {
            items: components["schemas"]["PackageAdmin"][];
        };
        CreatePackageRequest: {
            /** Format: uuid */
            destinationId: string;
            slug: string;
            titleEn: string;
            titleAr: string;
            summaryEn?: string | null;
            summaryAr?: string | null;
            marketCode?: string;
            /** @description Optional trip_preview v1 or legacy ubud_trip_preview v1 JSON; nights derive durationDays */
            content?: {
                [key: string]: unknown;
            } | null;
        };
        UpdatePackageRequest: {
            titleEn?: string;
            titleAr?: string;
            summaryEn?: string | null;
            summaryAr?: string | null;
            content?: {
                [key: string]: unknown;
            } | null;
        };
        PlannerGenerateRequest: {
            /** @enum {string} */
            destination: "phuket" | "bangkok" | "chiang-mai" | "help_me_choose";
            /** @enum {string} */
            dateMode: "exact" | "flexible_month" | "flexible_range";
            /** Format: date */
            checkIn?: string;
            /** Format: date */
            checkOut?: string;
            nights?: number;
            /**
             * @description Select a complete live Thailand trip option previously shown by the planner.
             * @enum {string}
             */
            thailandComboChoice?: "base" | "flight_upgrade" | "hotel_upgrade" | "activity_add";
            /** @description Thailand combo overnight segments. When bangkok and phuket are both present, order must be bangkok then phuket (Cairo → Bangkok → Phuket → home). */
            segments?: {
                /** @enum {string} */
                destination: "bangkok" | "phuket";
                nights: number;
                stayAreaSlug?: string;
            }[];
            preferredMonth?: number;
            preferredYear?: number;
            /** Format: date */
            flexibleFrom?: string;
            /** Format: date */
            flexibleTo?: string;
            adults: number;
            childrenAges?: number[];
            requireWholeUnit?: boolean;
            occupancyCode?: string;
            budgetAmountMinor?: number;
            budgetCurrency?: string;
            /** @enum {string} */
            budgetKind?: "target" | "hard_cap";
            budgetInclusions?: ("stays" | "activities" | "flights" | "transfers" | "meals" | "other")[];
            interests?: ("culture" | "adventure" | "food" | "nature" | "nightlife")[];
            /** @enum {string} */
            pace?: "relaxed" | "balanced" | "packed";
            restrictions?: components["schemas"]["PlannerRestrictions"];
            marketCode?: string;
            displayCurrency?: string;
            /** Format: date */
            asOfDate?: string;
            /** @description IATA origin airport when flights are included. Required when the all-in mock budget flag is enabled and flights are a budget inclusion. */
            departureAirportCode?: string;
        };
        PlannerRestrictions: {
            dietary?: string[];
            accessibility?: string[];
            minAgeYears?: number;
            safety?: string[];
            excludedPlaceIds?: string[];
            excludedExperienceIds?: string[];
            excludedTags?: string[];
        };
        PlannerLimitation: {
            code: string;
            message: string;
            field?: string;
        };
        PlannerScheduleStop: {
            dayNumber: number;
            /** @enum {string} */
            role: "accommodation" | "experience" | "meal" | "rest" | "transfer";
            startLocal: string;
            endLocal: string;
            /** Format: uuid */
            placeId?: string;
            /** Format: uuid */
            experienceId?: string;
            /** Format: uuid */
            offerId?: string;
            /** Format: uuid */
            accommodationUnitId?: string;
            areaSlug?: string;
            durationMinutes: number;
            label: string;
        };
        PlannerSelectedInventory: {
            /** Format: uuid */
            destinationId: string;
            /** Format: uuid */
            placeId: string;
            /** Format: uuid */
            accommodationUnitId: string;
            /** Format: uuid */
            stayOfferId?: string;
            experiences: {
                /** Format: uuid */
                experienceId: string;
                /** Format: uuid */
                offerId: string;
                /** Format: date */
                serviceDate: string;
                /** Format: uuid */
                placeId: string;
            }[];
        };
        PlannerGenerateResponse: {
            /** @enum {string} */
            outcome: "validated_complete" | "validated_incomplete_estimate" | "no_match";
            /** @enum {string} */
            destinationScope: "phuket" | "bangkok" | "chiang-mai";
            /** @description Present for Thailand Bangkok→Phuket overnight combo personalize. Includes forced city order, domestic BKK→HKT quote id, and mock open-jaw international leg ids (origin→BKK outbound, HKT→origin return). */
            combo?: ({
                order?: string[];
                domesticLeg?: {
                    [key: string]: unknown;
                };
                domesticQuoteId?: string;
                openJaw?: {
                    wired?: boolean;
                    outboundQuoteId?: string | null;
                    returnQuoteId?: string | null;
                } & {
                    [key: string]: unknown;
                };
                segmentOutcomes?: {
                    [key: string]: unknown;
                }[];
            } & {
                [key: string]: unknown;
            }) | null;
            datesEvaluated: string[];
            /** Format: date */
            selectedCheckIn?: string;
            /** Format: date */
            selectedCheckOut?: string;
            nights?: number;
            schedule?: components["schemas"]["PlannerScheduleStop"][];
            selected?: components["schemas"]["PlannerSelectedInventory"];
            /** @description EstimateService result payload when a schedule was priced */
            estimate?: {
                [key: string]: unknown;
            } | null;
            hardBudgetFit: boolean | null;
            supplierConfirmationRequired: boolean;
            limitations: components["schemas"]["PlannerLimitation"][];
            blockingConstraints: components["schemas"]["PlannerLimitation"][];
            versions: {
                templateVersion: string;
                transferMatrixVersion: string;
                scoringVersion: string;
                calculationVersion?: string;
            };
            /** @description Must be 0 for Prompt 5 deterministic path */
            aiProviderCalls: number;
            /** @description Version label for synthetic all-in quotes when used */
            allInQuoteVersion?: string;
            /** @description Human-readable selection note (e.g. "Cheapest trip checked.") when the all-in mock budget planner ranked complete options */
            selectionReason?: string;
            /** @description True when the trip total used labeled synthetic/mock quotes */
            syntheticPricing?: boolean;
            /** @description False until live flights, transfers, and approved FX can verify an all-in total. Synthetic mock amounts never claim a real trip fits. Live itinerary mode may set true only when every required cost is covered. */
            liveBudgetVerified?: boolean | null;
            hotelObservation?: components["schemas"]["PlannerHotelObservationSummary"];
            flightObservation?: {
                status: string;
                requests: number;
                /** @description Lowest verified seller round-trip observation when present */
                quote: {
                    [key: string]: unknown;
                } | null;
            } | null;
            transferReferences?: {
                /** @enum {string} */
                direction: "airport_to_hotel" | "hotel_to_airport";
                pickupLocal: string | null;
                totalMinor: number;
                currency: string;
                vehicle: string;
                source: string;
                fitAssumption: string;
                /** Format: uuid */
                areaRateId?: string;
                priceBasis?: string;
                driveMinutes?: number | null;
            }[];
            /** @description True when staff-approved pilot transfer references are treated as fitting the selected flights without revalidating pickup times. */
            transferFitAssumed?: boolean;
            /** @description Owner-scoped expiring preview credential issued for live generate */
            previewToken?: string;
            /** Format: date-time */
            previewExpiresAt?: string;
            /** @description Version label for the live itinerary composer when used */
            liveItineraryQuoteVersion?: string;
            liveSearch?: components["schemas"]["PlannerLiveSearchStatus"];
            /** @description Better complete trips found after the traveler started reviewing the primary. Explicit selection is required; the reviewed itinerary stays until chosen. */
            alternateOptions?: components["schemas"]["PlannerLiveAlternateOption"][];
        };
        PlannerLiveSearchStatus: {
            /** Format: uuid */
            sessionId: string;
            /** @enum {string} */
            status: "comparing" | "complete" | "expired" | "quota_exhausted" | "deadline_reached" | "cancelled";
            datesChecked: string[];
            datesPending: string[];
            comparisonVisible: boolean;
        };
        PlannerLiveAlternateOption: {
            /** Format: date */
            selectedCheckIn: string;
            /** Format: date */
            selectedCheckOut: string;
            totalMinor: number;
            currency: string;
            previewToken?: string;
            selectionKey: string;
            hotelNames?: string[];
            activityNames?: string[];
            hotels?: {
                destination: string;
                name: string;
                area: string | null;
                room: string;
            }[];
        };
        PlannerLiveSearchPoll: {
            liveSearch: components["schemas"]["PlannerLiveSearchStatus"];
            selectionReason?: string | null;
            alternateOptions: components["schemas"]["PlannerLiveAlternateOption"][];
            /** Format: date */
            primarySelectedCheckIn?: string | null;
            primaryTotalMinor?: number | null;
        };
        PlannerLiveSearchSelectResponse: {
            plan: components["schemas"]["PlannerGenerateResponse"];
            requiresAcceptance: boolean;
            /** Format: date */
            previousSelectedCheckIn: string | null;
            previousTotalMinor: number | null;
            priceDifferenceMinor: number | null;
            refreshed: boolean;
        };
        PhuketLiveQuotePilot: {
            /** @constant */
            adults: 2;
            /** Format: date */
            checkIn: string;
            /** Format: date */
            checkOut: string;
            /** @enum {string} */
            hotelStatus: "ok" | "unsupported_party" | "no_results" | "not_configured";
            hotel: {
                /** Format: uuid */
                placeId: string;
                hotelName: string;
                /** Format: date */
                checkIn: string;
                /** Format: date */
                checkOut: string;
                totalMinor: number;
                /** @constant */
                currency: "USD";
                /** @constant */
                status: "priced";
                /** @constant */
                supplierConfirmationRequired: true;
            } | null;
            flight: {
                /** @enum {string} */
                status: "observed" | "no_results" | "baggage_unverified" | "search_cap_reached" | "quota_exhausted" | "provider_unavailable";
                requests: number;
                quote: {
                    totalMinor: number;
                    /** @constant */
                    currency: "USD";
                    seller: string;
                    /** @constant */
                    checkedBagsPerAdult: 1;
                    /** @description Seller wording that shows an included checked bag per adult on the round-trip fare. */
                    baggageEvidence: string;
                    outboundDurationMinutes: number;
                    inboundDurationMinutes: number;
                    /** @enum {integer} */
                    outboundStops: 0 | 1;
                    /** @enum {integer} */
                    inboundStops: 0 | 1;
                    outbound: components["schemas"]["PilotFlightSegment"][];
                    inbound: components["schemas"]["PilotFlightSegment"][];
                } | null;
            } | null;
            transferReferences: {
                /** @enum {string} */
                direction: "airport_to_hotel" | "hotel_to_airport";
                pickupLocal: string;
                totalMinor: number;
                currency: string;
                vehicle: string;
                source: string;
            }[];
            /** @constant */
            liveBudgetVerified: false;
            /** @constant */
            supplierConfirmationRequired: true;
        };
        PilotFlightSegment: {
            from: string;
            to: string;
            departureLocal: string;
            arrivalLocal: string;
            flightNumber: string;
        };
        PlannerHotelObservation: {
            /** Format: uuid */
            placeId: string;
            /** Format: date */
            checkIn: string;
            /** Format: date */
            checkOut: string;
            /** @constant */
            currency: "USD";
            totalMinor: number | null;
            hotelName?: string | null;
            /** @constant */
            supplierConfirmationRequired: true;
            datesChecked?: {
                /** Format: date */
                checkIn: string;
                /** Format: date */
                checkOut: string;
            }[];
            possibleCheckInDates?: number;
            rangeCoverage?: number;
            /** @description Present as Cheapest stay checked. when a priced observation was ranked */
            selectionReason?: string | null;
            /** @enum {string} */
            status?: "ok" | "unsupported_party" | "no_results" | "not_configured";
        };
        PlannerHotelObservationSummary: {
            status: string;
            hotelName: string | null;
            /** Format: uuid */
            placeId: string | null;
            /** Format: date */
            checkIn: string | null;
            /** Format: date */
            checkOut: string | null;
            amountMinor: number | null;
            /** @constant */
            currency: "USD";
            /** @constant */
            supplierConfirmationRequired: true;
            datesChecked: {
                /** Format: date */
                checkIn: string;
                /** Format: date */
                checkOut: string;
            }[];
            possibleCheckInDates: number;
            rangeCoverage: number;
            selectionReason: string | null;
        };
        PlannerPersonalizeResponse: components["schemas"]["PlannerGenerateResponse"] & {
            /** @enum {string} */
            mode: "personalized" | "deterministic_fallback";
            previewToken?: string;
            /** Format: date-time */
            previewExpiresAt?: string;
            planning?: {
                [key: string]: unknown;
            };
        };
        PlannerPreviewSaveRequest: {
            clientRequestKey?: string;
            title?: string;
        };
        PlannerDraftRow: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            destinationId?: string | null;
            title?: string | null;
            constraints: {
                [key: string]: unknown;
            };
            planVersion: number;
            plannerSource: string | null;
            /** Format: uuid */
            estimateSnapshotId?: string | null;
            /** Format: date */
            selectedCheckIn?: string | null;
            /** Format: date */
            selectedCheckOut?: string | null;
            plannerVersions?: {
                [key: string]: unknown;
            } | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
        };
        PlannerItineraryItem: {
            /** Format: uuid */
            id: string;
            position: number;
            title?: string | null;
            notes?: string | null;
            role?: string | null;
            /** Format: uuid */
            placeId?: string | null;
            /** Format: uuid */
            experienceId?: string | null;
            /** Format: uuid */
            accommodationUnitId?: string | null;
            /** Format: uuid */
            offerId?: string | null;
            startLocal?: string | null;
            endLocal?: string | null;
            durationMinutes?: number | null;
            areaSlug?: string | null;
        };
        PlannerItineraryDay: {
            /** Format: uuid */
            id: string;
            position: number;
            label?: string | null;
            /** Format: date */
            localDate?: string | null;
            items: components["schemas"]["PlannerItineraryItem"][];
        };
        PlannerDraftView: {
            draft: components["schemas"]["PlannerDraftRow"];
            /** @description Traveler-facing Phuket planner snapshot (kind phuket_planner_v1) */
            content?: {
                [key: string]: unknown;
            } | null;
            itinerary: components["schemas"]["PlannerItineraryDay"][];
            estimateSummary?: {
                [key: string]: unknown;
            } | null;
            refreshNeeded: boolean;
            planVersion: number;
            schedule?: components["schemas"]["PlannerScheduleStop"][];
            selected?: components["schemas"]["PlannerSelectedInventory"];
            limitations?: components["schemas"]["PlannerLimitation"][];
        };
        PlannerDraftMutationResponse: components["schemas"]["PlannerDraftView"] & {
            conflict?: boolean;
            /** @description Signed minor-unit change vs the draft estimate before this mutation */
            estimateDeltaGroupTotalMinor?: number | null;
            previousGroupTotalMinor?: number | null;
            nextGroupTotalMinor?: number | null;
        };
        PlannerReplaceStayRequest: {
            expectedPlanVersion: number;
            /** Format: uuid */
            unitId: string;
            /** Format: uuid */
            offerId?: string;
        };
        PlannerReplaceExperienceRequest: {
            expectedPlanVersion: number;
            /** Format: uuid */
            experienceId: string;
            /** Format: uuid */
            offerId: string;
            /** Format: uuid */
            replaceExperienceId?: string;
        };
        PlannerRemoveExperienceRequest: {
            expectedPlanVersion: number;
            /** Format: uuid */
            experienceId: string;
        };
        PlannerRegenerateDayRequest: {
            expectedPlanVersion: number;
            dayNumber: number;
        };
        PlannerExpectedVersionRequest: {
            expectedPlanVersion: number;
        };
        PlannerAcceptRefreshRequest: {
            expectedPlanVersion: number;
            previewToken: string;
        };
        PlannerDraftRefreshPreview: {
            /** Format: uuid */
            draftId: string;
            basePlanVersion: number;
            previewToken: string;
            /** Format: date-time */
            previewExpiresAt: string;
            /** @description Traveler-facing refreshed snapshot (not yet saved) */
            content: {
                [key: string]: unknown;
            };
            estimateSummary: {
                [key: string]: unknown;
            } | null;
            schedule: components["schemas"]["PlannerScheduleStop"][];
            selected: components["schemas"]["PlannerSelectedInventory"];
            limitations: components["schemas"]["PlannerLimitation"][];
        };
        /** @description RFC 7807 problem+json */
        Problem: {
            /** Format: uri */
            type: string;
            title: string;
            status: number;
            detail?: string;
            code?: string;
            request_id?: string;
        };
    };
    responses: {
        /** @description Validation failed */
        BadRequest: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Missing or invalid access token */
        Unauthorized: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Insufficient permissions */
        Forbidden: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Resource not found */
        NotFound: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /**
         * @description Resource state conflict (for example, a stale concurrent lifecycle
         *     transition where the expected from-status no longer matches)
         */
        Conflict: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
    };
    parameters: {
        Slug: string;
        DestinationId: string;
        CatalogRevisionId: string;
        TripDraftId: string;
        PackageId: string;
        CountryFilter: string;
        FeaturedFilter: "true" | "false";
        SearchQuery: string;
        Limit: number;
        Offset: number;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getHealth: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Service process is alive */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthResponse"];
                };
            };
        };
    };
    getReady: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Service is ready to accept traffic */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReadyResponse"];
                };
            };
            /** @description Service is not ready (e.g. database configured but unreachable) */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReadyResponse"];
                };
            };
        };
    };
    getMeta: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Build / API metadata */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MetaResponse"];
                };
            };
        };
    };
    getMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Authenticated caller profile foundation */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MeResponse"];
                };
            };
            /** @description Missing or invalid access token */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    bootstrapCustomerProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Account and customer profile ensured for the caller */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BootstrapCustomerProfileResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            /** @description Database is not configured or unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getAccountDeletionRequest: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The current request, or null if the traveler has not requested deletion */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        request: components["schemas"]["AccountDeletionRequest"] | null;
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
        };
    };
    requestAccountDeletion: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Request recorded */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AccountDeletionRequest"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    listOpenAccountDeletions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Up to 100 open requests, oldest first */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: (components["schemas"]["AccountDeletionRequest"] & {
                            /** Format: uuid */
                            userId: string;
                        })[];
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    fulfillAccountDeletion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Account deletion completed */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "completed";
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            /** @description Account has records requiring a retention review */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Fulfillment unavailable or auth deletion requires retry */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    listTripDrafts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Owner-scoped trip draft list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripDraftListResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            /** @description Database is not configured or unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    createTripDraft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateTripDraftRequest"];
            };
        };
        responses: {
            /** @description Trip draft created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripDraft"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            /** @description Database is not configured or unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getTripDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["TripDraftId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Trip draft detail */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripDraft"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description Database is not configured or unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    deleteTripDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["TripDraftId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Draft soft-deleted */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
            /** @description Database is not configured or unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    updateTripDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["TripDraftId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateTripDraftRequest"];
            };
        };
        responses: {
            /** @description Updated trip draft */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripDraft"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description Database is not configured or unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getTripDraftItinerary: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["TripDraftId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Owner-scoped itinerary for the draft */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripDraftItineraryResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description Database is not configured or unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listStaffPaymentRefunds: {
        parameters: {
            query: {
                bookingId: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Refunds, eligible charges, and booked totals */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffPaymentRefundLedger"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    requestStaffPaymentRefund: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StaffPaymentRefundRequest"];
            };
        };
        responses: {
            /** @description The new or existing refund and whether it was created */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        refund: components["schemas"]["StaffPaymentRefund"];
                        created: boolean;
                    };
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    retryStaffPaymentRefund: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                refundId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Current refund state */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffPaymentRefund"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listStaffDemoTripBookings: {
        parameters: {
            query?: {
                id?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Staff booking summaries */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffDemoTripBookingList"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    updateDemoBookingService: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateDemoBookingServiceRequest"];
            };
        };
        responses: {
            /** @description Booking with updated service checklist */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DemoTripBooking"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    recordThailandStayReplacement: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reservationReference: string;
                    /** @enum {boolean} */
                    sameTermsConfirmed: true;
                };
            };
        };
        responses: {
            /** @description The replacement booking service and whether the request was a replay */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        replacementServiceId: string;
                        reused: boolean;
                    };
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    recordThailandStayCancellation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason: string;
                    cancellationReference?: string;
                };
            };
        };
        responses: {
            /** @description The recorded cancellation and whether the request was a replay */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        reused: boolean;
                        cancellation: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            bookingId: string;
                            /** Format: uuid */
                            serviceId: string;
                            /** Format: date-time */
                            cancelledAt: string;
                            /** Format: uuid */
                            cancelledBy: string;
                            reason: string;
                            cancellationReference: string | null;
                        };
                    };
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    getStaffDemoBookingServiceDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Signed document URL */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookingDocumentDownload"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    uploadDemoBookingServiceDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    file: string;
                };
            };
        };
        responses: {
            /** @description Booking with document metadata attached */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DemoTripBooking"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listHotelBookingQueue: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Awaiting hotel booking queue */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HotelBookingQueue"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    getHotelBooking: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Hotel booking detail */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HotelBookingDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    recordHotelReservation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RecordHotelReservationRequest"];
            };
        };
        responses: {
            /** @description Hotel booking detail with the recorded reservation */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HotelBookingDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            /** @description The stay or its reservation is already confirmed */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    uploadHotelBookingVoucher: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    file: string;
                };
            };
        };
        responses: {
            /** @description Hotel booking detail with voucher metadata */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HotelBookingDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            /** @description No hotel reservation has been recorded yet */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    cancelHotelBooking: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description Staff-only. */
                    reason: string;
                };
            };
        };
        responses: {
            /** @description Hotel booking detail after cancellation */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HotelBookingDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            /** @description The stay is not confirmed */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    confirmHotelBooking: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Confirmed hotel booking */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HotelBookingDetail"] & {
                        replayed: boolean;
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            /** @description A reference or the traveler's acceptance is missing, or the traveler price would increase */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    listDemoTripBookings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The caller's saved demo bookings, newest first */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DemoTripBookingList"];
                };
            };
            401: components["responses"]["Unauthorized"];
        };
    };
    createDemoTripBooking: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateDemoTripBookingRequest"];
            };
        };
        responses: {
            /** @description Saved or replayed demo booking */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DemoTripBooking"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description The selected quote is missing, replaced, stale, or expired */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getDemoTripBooking: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Owned demo booking */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DemoTripBooking"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    getDemoBookingServiceDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Signed document URL */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookingDocumentDownload"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    getHotelChange: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Hotel changes, if any */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HotelChange"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    acceptHotelChange: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                serviceId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: string;
                };
            };
        };
        responses: {
            /** @description Accepted hotel changes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HotelChange"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description No changes are waiting, or the changes were updated since they were shown */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    listSupportThreads: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Support threads for the traveler, unread staff replies first */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupportThreadList"];
                };
            };
            401: components["responses"]["Unauthorized"];
        };
    };
    getSupportThreadByBooking: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                bookingId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Existing support conversation (marks traveler unread cleared) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupportThreadDetail"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    postSupportMessageByBooking: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                bookingId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PostSupportMessageRequest"];
            };
        };
        responses: {
            /** @description Thread after the message was accepted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupportThreadDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    getSupportThread: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                threadId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Support conversation with message history */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupportThreadDetail"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    listStaffSupportThreads: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Support threads, unread traveler messages first */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupportThreadList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    getStaffSupportThread: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                threadId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Support conversation with message history */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupportThreadDetail"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    postStaffSupportMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                threadId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PostSupportMessageRequest"];
            };
        };
        responses: {
            /** @description Thread after the reply was accepted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupportThreadDetail"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listStaffTripRequests: {
        parameters: {
            query?: {
                id?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Staff trip request summaries (includes staff-only note) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffTripRequestList"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    getStaffTripRequest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Staff trip request with itinerary snapshot and staff note */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffTripRequest"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    updateStaffTripRequest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateTripRequestRequest"];
            };
        };
        responses: {
            /** @description Updated staff trip request */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffTripRequest"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            /** @description Illegal status transition (e.g. changing a declined request) */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    listTripRequests: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The caller's trip requests, newest first (no staff notes) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripRequestList"];
                };
            };
            401: components["responses"]["Unauthorized"];
        };
    };
    createTripRequest: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateTripRequestRequest"];
            };
        };
        responses: {
            /** @description Existing historical trip request for this draft (idempotent) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripRequest"];
                };
            };
            /** @description Created or replayed trip request (legacy; no longer issued for new drafts) */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripRequest"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description Manual trip requests are retired for new drafts */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getTripRequest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Owned trip request (no staff notes) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripRequest"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    getTripDraftQuote: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["TripDraftId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Current saved demo quote */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripDraftQuote"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    createTripDraftQuote: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["TripDraftId"];
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": {
                    /** @description If specified, this snapshot must match the current saved draft before pricing. */
                    expectedConstraints?: {
                        [key: string]: unknown;
                    };
                };
            };
        };
        responses: {
            /** @description Saved demo quote in whole EGP */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TripDraftQuote"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description Saved selections differ from the expected snapshot */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    observePhuketLiveQuotePilot: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    origin: string;
                    /** Format: date */
                    checkIn: string;
                    /** Format: date */
                    checkOut: string;
                    /** Format: uuid */
                    placeId: string;
                    /** @constant */
                    adults: 2;
                };
            };
        };
        responses: {
            /** @description Flight and hotel observations with dated transfer references */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PhuketLiveQuotePilot"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    checkSelectedHotelQuote: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    placeId: string;
                    /** Format: date */
                    checkIn: string;
                    /** Format: date */
                    checkOut: string;
                    /** @constant */
                    adults: 2;
                    /** @constant */
                    children: 0;
                };
            };
        };
        responses: {
            /** @description Transient quote observation with supplier confirmation required */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerHotelObservation"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description Provider configuration or quota unavailable */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    preparePhuketCheckoutOffer: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    draftId?: string;
                    previewToken?: string;
                    expectedPlanVersion?: number;
                    clientRequestKey: string;
                    title?: string;
                };
            };
        };
        responses: {
            /** @description Checkout offer ready for traveler acceptance and payment */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PhuketCheckoutOffer"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description Price or inventory drift; accept refreshed offer */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    payPhuketCheckoutOffer: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    offerToken: string;
                    offerFingerprint: string;
                    clientRequestKey: string;
                    simulateFailure?: boolean;
                    /** @description Required to open Paymob Live checkout after the traveler reviews the payment terms. */
                    acknowledgeLivePayment?: boolean;
                };
            };
        };
        responses: {
            /** @description Booking payment ledger and the outcome of opening checkout */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PhuketBookingPaymentView"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description Offer mismatch, expiry, or payment conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    payPhuketBookingBalance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    clientRequestKey: string;
                    simulateFailure?: boolean;
                };
            };
        };
        responses: {
            /** @description Updated payment ledger */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PhuketBookingPaymentView"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            /** @description Balance not due or Operations not confirmed */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getPhuketBookingPayment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Payment ledger + booking snapshot */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PhuketBookingPaymentView"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    generatePlannerItinerary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlannerGenerateRequest"];
            };
        };
        responses: {
            /** @description Planner outcome (complete, incomplete estimate, or no-match) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerGenerateResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            /** @description Planner flag disabled or route unavailable */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            /** @description Database is not configured or unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
        };
    };
    getPlannerLiveSearch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Live search session snapshot */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerLiveSearchPoll"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    selectPlannerLiveSearchAlternate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    selectionKey: string;
                    clientRequestKey?: string;
                };
            };
        };
        responses: {
            /** @description Selected alternate plan with checkout credential */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerLiveSearchSelectResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    personalizePlannerItinerary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlannerGenerateRequest"] & {
                    clientRequestKey?: string;
                };
            };
        };
        responses: {
            /** @description Personalized or deterministic-fallback planner outcome */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerPersonalizeResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    savePlannerPreview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["PlannerPreviewSaveRequest"];
            };
        };
        responses: {
            /** @description Saved planner draft */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerDraftView"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    getPlannerDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Planner draft view */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerDraftView"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    replacePlannerDraftStay: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlannerReplaceStayRequest"];
            };
        };
        responses: {
            /** @description Updated draft or version conflict payload */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerDraftMutationResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    replacePlannerDraftExperience: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlannerReplaceExperienceRequest"];
            };
        };
        responses: {
            /** @description Updated draft or version conflict payload */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerDraftMutationResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    removePlannerDraftExperience: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlannerRemoveExperienceRequest"];
            };
        };
        responses: {
            /** @description Updated draft with estimate delta, or version conflict payload */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerDraftMutationResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    regeneratePlannerDraftDay: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlannerRegenerateDayRequest"];
            };
        };
        responses: {
            /** @description Updated draft or version conflict payload */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerDraftMutationResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    previewPlannerDraftRefresh: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlannerExpectedVersionRequest"];
            };
        };
        responses: {
            /** @description Fresh preview for the same draft */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerDraftRefreshPreview"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    acceptPlannerDraftRefresh: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PlannerAcceptRefreshRequest"];
            };
        };
        responses: {
            /** @description Draft updated with the accepted preview */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlannerDraftMutationResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listPackages: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Published packages travelers can customize in Build */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackagePublicListResponse"];
                };
            };
        };
    };
    getPackage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: components["parameters"]["Slug"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Published package */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackagePublic"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    adminListPackages: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Staff package list (includes unpublished and legacy rows) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackageAdminListResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminCreatePackage: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePackageRequest"];
            };
        };
        responses: {
            /** @description Created unpublished package */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackageAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            409: components["responses"]["Conflict"];
        };
    };
    adminGetPackage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["PackageId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Staff package detail */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackageAdmin"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminUpdatePackage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["PackageId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdatePackageRequest"];
            };
        };
        responses: {
            /** @description Updated unpublished package */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackageAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminUnpublishPackage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["PackageId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Package is unpublished */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackageAdmin"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminPublishPackage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["PackageId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Package is published */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackageAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminUploadPackageCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["PackageId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /**
                     * Format: binary
                     * @description Cover image (JPEG, PNG, or WebP; max 5 MiB)
                     */
                    file: string;
                    altTextEn: string;
                    altTextAr?: string;
                };
            };
        };
        responses: {
            /** @description Package with updated cover media */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackageAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminDeletePackageCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["PackageId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Package after cover removal */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackageAdmin"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminUpdatePackageCoverAlt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["PackageId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdatePackageCoverAltRequest"];
            };
        };
        responses: {
            /** @description Package with updated cover alt text */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackageAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    listDestinations: {
        parameters: {
            query?: {
                country?: components["parameters"]["CountryFilter"];
                featured?: components["parameters"]["FeaturedFilter"];
                q?: components["parameters"]["SearchQuery"];
                limit?: components["parameters"]["Limit"];
                offset?: components["parameters"]["Offset"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Paginated published destinations */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationListResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
        };
    };
    getDestination: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: components["parameters"]["Slug"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Published destination */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationPublic"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    listCatalogPlaces: {
        parameters: {
            query?: {
                country?: components["parameters"]["CountryFilter"];
                city?: string;
                area?: string;
                /** @description Optional exact match on the place's destination slug. When omitted, destination filtering is unchanged. When provided, must be nonblank and at most 120 characters. */
                destinationSlug?: string;
                category?: components["schemas"]["PlaceCategory"];
                subcategory?: string;
                minRating?: number;
                priceLevel?: number;
                tag?: string;
                featured?: components["parameters"]["FeaturedFilter"];
                q?: components["parameters"]["SearchQuery"];
                sort?: "name" | "rating" | "updated";
                limit?: components["parameters"]["Limit"];
                offset?: components["parameters"]["Offset"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Paginated published places */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlaceListResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
        };
    };
    getCatalogPlace: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: components["parameters"]["Slug"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Published place with public media */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlacePublic"];
                };
            };
            404: components["responses"]["NotFound"];
        };
    };
    listCatalogCategories: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Category groups and subcategories */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CategoryListResponse"];
                };
            };
        };
    };
    listCatalogTags: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Active tags */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagListResponse"];
                };
            };
        };
    };
    listGeoCountries: {
        parameters: {
            query?: {
                /** @description When true, only active countries (default true when omitted by clients that pass it) */
                active?: "true" | "false";
                q?: components["parameters"]["SearchQuery"];
                limit?: components["parameters"]["Limit"];
                offset?: components["parameters"]["Offset"];
                /** @description When true, include resolved country media map on each item */
                includeMedia?: "true" | "false";
                /**
                 * @description Platform preference for media resolution (`web` or `mobile`).
                 *     Falls back to shared media when a platform-specific asset is absent.
                 *     Ignored unless `includeMedia=true`. Defaults to `web`.
                 */
                platform?: "web" | "mobile";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Country list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GeoCountryListResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
        };
    };
    getGeoCountry: {
        parameters: {
            query?: {
                /** @description Platform preference for media resolution. Defaults to `web`. */
                platform?: "web" | "mobile";
            };
            header?: never;
            path: {
                /** @description ISO-3166-1 alpha-2 country code */
                code: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Country detail */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GeoCountry"];
                };
            };
            400: components["responses"]["BadRequest"];
            404: components["responses"]["NotFound"];
        };
    };
    listGeoCities: {
        parameters: {
            query?: {
                country?: components["parameters"]["CountryFilter"];
                q?: components["parameters"]["SearchQuery"];
                limit?: components["parameters"]["Limit"];
                offset?: components["parameters"]["Offset"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description City list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GeoCityListResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
        };
    };
    adminListCatalogDestinations: {
        parameters: {
            query?: {
                q?: components["parameters"]["SearchQuery"];
                country?: components["parameters"]["CountryFilter"];
                featured?: components["parameters"]["FeaturedFilter"];
                lifecycleStatus?: components["schemas"]["LifecycleStatus"];
                /** @description Filter by parent destination id; omit for any */
                parentId?: string;
                /** @description When true, only destinations with no parent */
                topLevelOnly?: "true" | "false";
                limit?: components["parameters"]["Limit"];
                offset?: components["parameters"]["Offset"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Staff destination list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationAdminListResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminCreateCatalogDestination: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateDestinationRequest"];
            };
        };
        responses: {
            /** @description Draft destination created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminGetCatalogDestination: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["DestinationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Staff destination detail */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationAdmin"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminUpdateCatalogDestination: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["DestinationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateDestinationRequest"];
            };
        };
        responses: {
            /** @description Updated destination */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminTransitionCatalogDestination: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["DestinationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LifecycleTransitionRequest"];
            };
        };
        responses: {
            /** @description Updated destination lifecycle */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminReplaceCatalogDestinationTags: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["DestinationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReplaceDestinationTagsRequest"];
            };
        };
        responses: {
            /** @description Destination with replaced tags */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminUploadDestinationCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["DestinationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /**
                     * Format: binary
                     * @description Cover image (JPEG, PNG, or WebP; max 5 MiB)
                     */
                    file: string;
                    altTextEn: string;
                    altTextAr?: string;
                };
            };
        };
        responses: {
            /** @description Destination with updated cover media */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminDeleteDestinationCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["DestinationId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Destination after cover removal */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationAdmin"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminUpdateDestinationCoverAlt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["DestinationId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateDestinationCoverAltRequest"];
            };
        };
        responses: {
            /** @description Destination with updated cover alt text */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DestinationAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminListAuditEvents: {
        parameters: {
            query: {
                entityType: "destination" | "place" | "import_run" | "poi" | "media" | "rating" | "price";
                entityId: string;
                limit?: components["parameters"]["Limit"];
                offset?: components["parameters"]["Offset"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Paginated audit events */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuditEventListResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminListCatalogCountries: {
        parameters: {
            query?: {
                active?: "true" | "false";
                q?: components["parameters"]["SearchQuery"];
                limit?: components["parameters"]["Limit"];
                offset?: components["parameters"]["Offset"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Country list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GeoCountryListResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminGetCatalogCountry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                code: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Country with staff media slots */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CountryAdmin"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminUploadCountryMedia: {
        parameters: {
            query?: {
                platform?: components["schemas"]["CountryMediaPlatform"];
            };
            header?: never;
            path: {
                code: string;
                role: components["schemas"]["CountryMediaRole"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    file: string;
                    altTextEn: string;
                    altTextAr?: string;
                    attribution?: string;
                    /** Format: uri */
                    sourceUrl?: string;
                };
            };
        };
        responses: {
            /** @description Country with updated media */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CountryAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminDeleteCountryMedia: {
        parameters: {
            query?: {
                platform?: components["schemas"]["CountryMediaPlatform"];
            };
            header?: never;
            path: {
                code: string;
                role: components["schemas"]["CountryMediaRole"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Country after media removal */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CountryAdmin"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminUpdateCountryMediaMetadata: {
        parameters: {
            query?: {
                platform?: components["schemas"]["CountryMediaPlatform"];
            };
            header?: never;
            path: {
                code: string;
                role: components["schemas"]["CountryMediaRole"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateCountryMediaMetadataRequest"];
            };
        };
        responses: {
            /** @description Country with updated media metadata */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CountryAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminExportBaliCatalogIdentity: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Bali identity export */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BaliCatalogIdentityExport"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminListCatalogPlaces: {
        parameters: {
            query?: {
                category?: string;
                q?: components["parameters"]["SearchQuery"];
                limit?: components["parameters"]["Limit"];
                offset?: components["parameters"]["Offset"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Staff place list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlaceListResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminCreateCatalogPlace: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePlaceRequest"];
            };
        };
        responses: {
            /** @description Draft place created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlaceAdminSummary"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminGetCatalogPlace: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Place with media references */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlaceAdmin"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminUploadPlaceCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /**
                     * Format: binary
                     * @description Cover image (JPEG, PNG, or WebP; max 5 MiB)
                     */
                    file: string;
                    altTextEn: string;
                    altTextAr?: string;
                };
            };
        };
        responses: {
            /** @description Place with updated cover media */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlaceAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminDeletePlaceCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Place with cover removed */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlaceAdmin"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminUpdatePlaceCoverAlt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdatePlaceCoverAltRequest"];
            };
        };
        responses: {
            /** @description Place with updated cover alt text */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlaceAdmin"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminTransitionCatalogPlace: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LifecycleTransitionRequest"];
            };
        };
        responses: {
            /** @description Updated place lifecycle */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlaceAdminSummary"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminListCatalogImportRuns: {
        parameters: {
            query?: {
                status?: components["schemas"]["CatalogImportRunStatus"];
                /** @description When set, filter dry-run vs apply runs */
                dryRun?: boolean;
                /** @description Case-insensitive substring match on source_label */
                sourceLabel?: string;
                limit?: components["parameters"]["Limit"];
                offset?: components["parameters"]["Offset"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Paginated import runs */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogImportRunListResponse"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminGetCatalogImportRun: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Import run detail */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogImportRunDetail"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminImportCatalog: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CatalogImportRequest"];
            };
        };
        responses: {
            /** @description Import preview or apply result */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogImportResult"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminGetCatalogIntakeCsvTemplate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description CSV template with BOM */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminGetCatalogIntakeXlsxTemplate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description XLSX workbook template */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminDryRunCatalogIntake: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /**
                     * Format: binary
                     * @description UTF-8 CSV or .xlsx Inventory workbook
                     */
                    file: string;
                    /**
                     * Format: binary
                     * @description Optional companion Sources CSV
                     */
                    sourcesFile?: string;
                    sourceLabel?: string;
                };
            };
        };
        responses: {
            /** @description Intake dry-run preview with per-row decisions */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogIntakeDryRunResult"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminGetCatalogIntakeBatch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                batchId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Batch metadata and rows */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogIntakeBatchDetail"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminApplyCatalogIntakeBatch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                batchId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["CatalogIntakeApplyRequest"];
            };
        };
        responses: {
            /** @description Apply outcomes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogIntakeApplyResult"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminListEnrichmentPermissions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Permission list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["EnrichmentPermission"][];
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminCreateEnrichmentPermission: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateEnrichmentPermissionRequest"];
            };
        };
        responses: {
            /** @description Permission created */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EnrichmentPermission"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminListEnrichmentExcerpts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Excerpt list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["EnrichmentExcerpt"][];
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminRevokeEnrichmentPermission: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Permission revoked */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            409: components["responses"]["Conflict"];
        };
    };
    adminCreateEnrichmentExcerpt: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateEnrichmentExcerptRequest"];
            };
        };
        responses: {
            /** @description Excerpt created */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EnrichmentExcerpt"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminPurgeExpiredEnrichmentExcerpts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Purge result */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        purged: number;
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminStartEnrichmentJob: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StartEnrichmentJobRequest"];
            };
        };
        responses: {
            /** @description Job review payload (or actionable needs_review state) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EnrichmentJobReview"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminGetEnrichmentJob: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Job review payload */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EnrichmentJobReview"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminRetryEnrichmentJob: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Job review payload after retry */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EnrichmentJobReview"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminListCatalogRevisions: {
        parameters: {
            query: {
                entity: "place" | "destination" | "experience";
                entityId: string;
                limit?: components["parameters"]["Limit"];
                offset?: components["parameters"]["Offset"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Revision list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogRevisionListResponse"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
        };
    };
    adminCreateCatalogRevision: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateCatalogRevisionRequest"];
            };
        };
        responses: {
            /** @description Draft revision created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogRevision"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminSubmitCatalogRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["CatalogRevisionId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Revision pending review */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogRevision"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminApproveCatalogRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["CatalogRevisionId"];
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": {
                    /** @default true */
                    failOnProtected?: boolean;
                };
            };
        };
        responses: {
            /** @description Applied or idempotent approve result */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogRevisionApproveResult"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminRejectCatalogRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["CatalogRevisionId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    rejectionReason: string;
                };
            };
        };
        responses: {
            /** @description Revision rejected */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogRevision"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminAttachCatalogFieldEvidence: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["CatalogRevisionId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateCatalogFieldEvidenceRequest"];
            };
        };
        responses: {
            /** @description Evidence created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogFieldEvidence"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminProtectCatalogField: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProtectCatalogFieldRequest"];
            };
        };
        responses: {
            /** @description Field protected */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogProtectedField"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminReleaseCatalogField: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReleaseCatalogFieldRequest"];
            };
        };
        responses: {
            /** @description Field released */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogProtectedField"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    adminListPlaceExperiences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Venue place id */
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Experience list */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["CatalogExperience"][];
                    };
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminCreatePlaceExperience: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Venue place id */
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateCatalogExperienceRequest"];
            };
        };
        responses: {
            /** @description Draft experience created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogExperience"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminGetCatalogExperience: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Experience */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogExperience"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    adminTransitionCatalogExperience: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LifecycleTransitionRequest"];
            };
        };
        responses: {
            /** @description Updated experience */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CatalogExperience"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listStaffStayQuotes: {
        parameters: {
            query?: {
                placeId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Staff stay quotes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffStayQuoteList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    issueStaffStayQuote: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["IssueStaffStayQuoteRequest"];
            };
        };
        responses: {
            /** @description Issued staff stay quote */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffStayQuote"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    getStaffStayQuote: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Staff stay quote */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffStayQuote"];
                };
            };
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
        };
    };
    reviseStaffStayQuote: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReviseStaffStayQuoteRequest"];
            };
        };
        responses: {
            /** @description Revised staff stay quote */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StaffStayQuote"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
    listTravelerStayQuotes: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Traveler stay quotes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TravelerStayQuoteList"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    getTravelerStayQuote: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Traveler stay quote */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TravelerStayQuote"];
                };
            };
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
        };
    };
    acceptTravelerStayQuote: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AcceptStaffStayQuoteRequest"];
            };
        };
        responses: {
            /** @description Accepted traveler stay quote */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TravelerStayQuote"];
                };
            };
            400: components["responses"]["BadRequest"];
            401: components["responses"]["Unauthorized"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["Conflict"];
        };
    };
}
