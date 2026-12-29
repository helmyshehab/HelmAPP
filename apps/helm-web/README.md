# helm-web

Helm حلم — traveler web (Next.js). First demo: public **Discover** → destination detail.

## Local

1. Copy `.env.example` → `.env.local` (public API base URL only; no staff tokens).
2. Ensure the Helm backend is running on that URL.
3. From the repo root: `pnpm --filter helm-web dev` → [http://127.0.0.1:3000](http://127.0.0.1:3000)

Uses `@helm/api-client-ts` (`listDestinations`, `getDestination`) with no auth.


## Public help pages

The Next.js traveler app serves /privacy, /support, and /account-deletion
without sign-in. The web deletion request uses the same traveler sign-in and
review queue as mobile. Submitting it does not fulfill a request or cancel a
booking.

Before publishing, set HELM_TRAVELER_SUPPORT_EMAIL to the approved traveler
support mailbox in the web build environment. This address becomes public.
Confirm ownership of that inbox and review the policy copy, including
retention and service providers, before using the URLs in store listings.
