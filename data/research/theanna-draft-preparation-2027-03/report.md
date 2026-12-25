# Theanna draft preparation report

Research and disposable import only. Shared catalog was not written. Bali stays unpublished. Exact-room stays stay off.

## Identity

No reusable Theanna place ID. Reuse Canggu destination `314581a8-4cf1-4c86-ba4b-c7186112d634`.

The private full-status export had 4 destinations, 120 places, and 0 mappings. Name, website, booking domain, and mapping found no Theanna match. Canggu already has 30 places; none is Theanna.

The export includes `addressText`, `latitude`, and `longitude`. Those keys were not omitted. All 120 place records had empty address and coordinate values, so address and coordinate matching could not be used. Details: `identity-review.json`.

## Draft

One draft, external key `canggu--theanna-villa-and-spa-canggu`.

- Editorial Arabic name `ثيانا فيلا آند سبا`, label `editorial_draft`, pronunciation review still required
- Address and coordinates from cited sources, not surveyed
- Official website `https://www.theannavilla.com/`
- Property type `villa` only. Room and pool claims stay in research at their recorded status: Aine identity and private pool supported; villa count 29 vs 35 conflicted; Aine area 100 m2 vs 116 sqm conflicted
- Checkout observation IDR 5,436,936 and full-price cancellation, modification, and no-show terms stay in research. They are not a bookable rate or traveler total

Import payload: `import.json`. Schema check against `helm.catalog.import.v1`: valid. Destinations omitted so Canggu is reused.

## Disposable Postgres verification

Database: loopback `helm_qa_theanna_draft` on `127.0.0.1:55441`. Shared catalog was not used.

Fixture:

- Canggu destination at the reused ID, published to match the export
- Existing published Canggu place with a protected English name
- One approved manual rate and its rate-history row

Results:

- Preview: 1 place would create, 0 destinations would create, 0 errors. Catalog and pricing tables unchanged
- Apply: one unpublished Theanna draft under Canggu destination `314581a8-4cf1-4c86-ba4b-c7186112d634`
- Replay of the same input: skipped, same place ID
- Existing destination ID, preserved place ID, approved/protected name, manual rate, and rate history unchanged
- Conflicting identity, same slug under a new external key: preview reported the conflict; apply rolled back
- Mixed batch with one invalid row (`nameAr` empty): preview and apply rejected the payload; the valid sibling row was not written
- Mixed batch with one conflicting identity: preview reported `places.1`; apply rolled back the whole JSON batch
- Public catalog: Theanna draft absent. The published fixture place remained visible
- No Theanna accommodation unit, offer, or rate row. IDR 5,436,936 was not stored as a rate

The import path, identity checks, and draft payload did not expose a bug. No code change was required.

## Bali baseline

Disposable `helm_qa_bali_preview` on the same loopback server:

- Baseline `--check`: pass. 28 leads, 1 link, 24 proposed drafts, 3 blocked, 0 applicable. Tables changed: none. Alila ID and fixture manual rate unchanged
- Enrichment `--check`: pass. Same counts. Tables changed: none
- `test/bali-pilot-import-preview.integration.test.ts`: 4 passed, 0 skipped
- Catalog import suites: 12 passed, 0 skipped
- `@helm/helm-backend` typecheck: pass

## Remaining evidence

- Arabic pronunciation review
- HELM geo check
- Villa count and Aine area conflicts
- Catalog address and coordinate matching, once place records store those fields
- Shared-catalog apply still needs a separate approval
