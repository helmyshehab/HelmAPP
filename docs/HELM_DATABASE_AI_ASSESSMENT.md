# HELM Database + AI Planner — Read-only assessment (Prompt 0)

**Status:** Ready for owner review (Prompt 0 **revision B** — PR1 protocol finalization). No implementation in this phase.  
**Evidence scope:** Repository and GitHub PR metadata only. Staging was **not** inspected.

---

## 1. Baseline reviewed

| Item | Value |
|------|-------|
| Spec / plan | [`docs/HELM_DATABASE_AI_CURSOR_PROMPTS.md`](HELM_DATABASE_AI_CURSOR_PROMPTS.md) |
| Commit reviewed | `origin/main` = **`6cf72f6`** (`Merge pull request #100 … explore-surprise-story-globe`) — matches plan baseline |
| Local worktree | Branch `feat/bali-add-another-stay` @ `c89b137` — **unrelated**; left untouched |
| Untracked at review | `docs/HELM_DATABASE_AI_CURSOR_PROMPTS.md` (assessment input) |
| Staging state | **Not observed** (no staging API, Supabase, or paid OpenAI calls) |

**Repo instructions used:** `.cursor/rules/helm-ui-governance.mdc`, design/interaction rules (reuse Build/Admin patterns; no new visual characteristic), `docs/CATALOG_IMPORT.md`, `docs/STEP6_CATALOG_OPERATIONS_SPEC.md`, root / backend READMEs.

---

## 2. Confirmed findings (file and migration refs)

### 2.1 Catalog / geo / import

- Geo: `geo.countries|regions|cities|areas` — `supabase/migrations/20261118220000_step4_database_foundation.sql`
- Destinations/places, lifecycle enum, category detail tables, tags, media, ratings, `catalog.sources`, `catalog.entity_sources`, `catalog.import_runs` — `20261118230000_step5_catalog_foundation.sql`
- External keys + operator curate RLS — `20261118232000_step5_import_integrity.sql`
- Import: Zod `helm.catalog.import.v1`, dry-run staff / apply **admin-only**, draft-only creates — `catalog-import.writer.ts`, `import-format.ts`
- Public catalog published-only — `catalog-public.controller.ts`
- **TH + THB already on main** (idempotent; no destinations/places) — `20261130200000_bootstrap_thailand_thb.sql`
- Phuket curated JSON: **30 places** (10 accommodation, 4 activity, 3 attraction, 5 restaurant, + cafe/nightlife/bar/beach_club) — `data/imports/thailand/phuket/phuket-curated-v1.json`

**Gaps:** no field-level evidence; no venue→experience graph; no rooms/units; no scheduled departures; no content revision rows; place transitions lack destination-style optimistic `from`-status concurrency; Drizzle omits sources/entity_sources/detail tables (raw SQL).

### 2.2 Pricing / packages / quotes

- `pricing.currencies`, polymorphic `pricing.price_records` with `verification_status ∈ {unverified, manual_verified, stale, rejected}` — Step 4 migration + Drizzle `schema.ts`
- Ubud quotes **do not** read `price_records` — hardcoded EGP maps in `ubud-draft-quote.ts` (`rateVersion` e.g. `ubud-demo-v2`)
- `PricingModule` / `QuotationsModule` stubs
- Packages: `packages.packages` + jsonb preview content (`ubud_trip_preview` / `trip_preview` v1) — curated demos, **not** offer inventory

### 2.3 Drafts, itinerary, requests, checkout

- `trips.trip_drafts` + `constraints_json` is the live Build path; `client_request_key` uniqueness
- Normalized `trips.itinerary_days` / `itinerary_items` — `20261121180000_trip_itinerary_foundation.sql` (position uniques, immutable `draft_id`, cross-draft reparent block); Nest **GET only**
- `trips.trip_draft_quotes`: PK `draft_id` (singleton upsert, rotates quote `id`), 30m TTL, `draft_updated_at` binding — `20261126120000_trip_draft_quotes.sql`
- `trips.trip_requests`: `unique(draft_id)`, immutable `constraints_json` snapshot — `20261127120000_trip_requests.sql`
- Demo checkout: `quote_id` unique; idempotent on `(user, draft, quote_id)`; **no DB unique on `draft_id`** → different-quote second booking possible (follow-up noted on merged [PR #99](https://github.com/helmyshehab/HelmAPP/pull/99))

### 2.4 Build / Surprise me / AI

- Flutter Build: questionnaire → local `planDemoTrip()` → Trip Preview; Surprise me is deterministic UX that still plans Ubud — **no network AI** (`trip_planner.dart`)
- Main also has budget-first / Explore Surprise storytelling (#100 family) — still not the server planner in this build plan
- AI: `ai.port.ts` + `MockAiAdapter`; empty `ai.module.ts`; **no product callers**. Port comment: paid APIs need Helmy approval

### 2.5 PR #97 status and overlap with new rates

| Field | Evidence |
|-------|----------|
| URL | https://github.com/helmyshehab/HelmAPP/pull/97 |
| State | **OPEN**, `mergeable: CONFLICTING` vs current main |
| CI | Most green; **Migration apply reproducibility = FAILURE** |
| Adds | `catalog.place_demo_rates` (1:1 place → EGP int), `catalog.flight_demo_rates`, Admin CRUD, Thailand quote/checkout, Money Takes You Thailand options |

**Overlap judgment:** Keep #97 as **illustrative demo rates** for traveler Thailand checkout if/when it lands. Do **not** treat `place_demo_rates` as the commercial monthly/offers model. Reuse from #97: staff rate-edit UX patterns, server calculator + quote **snapshot immutability**, OpenAPI quote wiring. Prompt 2 introduces rooms/offers/observations/monthly profiles **beside** demo tables until demo paths are retired behind a flag.

**Do not block Prompt 1** on #97 merge; Prompt 2 must reconcile after #97 merges or is abandoned.

---

## 3. Reuse / extend / gap matrix

| Capability | Verdict | Notes |
|------------|---------|-------|
| `catalog.places` + lifecycle + public APIs | **Reuse** | Canonical venue/offering identity; preserve IDs/slugs |
| `sources` / `entity_sources` | **Extend** | Entity grain → add field-level evidence; keep entity links |
| JSON import + Admin import UI | **Extend** | Spreadsheet intake maps into same dry-run/apply + draft creates |
| `pricing.currencies` + THB | **Reuse** | Already on main |
| `pricing.price_records` | **Extend** | Observation/provenance spine; insufficient alone for rooms/offers/monthly profiles |
| #97 `place`/`flight_demo_rates` | **Parallel demo** | Illustrative EGP; separate from commercial offers |
| `packages.packages` content | **Reuse curated demos** | Do **not** overload as master itinerary inventory |
| `trip_drafts` + `client_request_key` | **Reuse** | Owner drafts + idempotent create |
| `constraints_json` | **Reuse then narrow** | Hold questionnaire answers; planner output prefers typed itinerary rows |
| `itinerary_days` / `items` | **Extend** | Add catalog refs, times, types; wire Nest writes |
| `trip_draft_quotes` | **Extend carefully** | Singleton OK for demo; pilot needs immutable estimate snapshots |
| `trip_requests` | **Reuse** | Pilot booking boundary: manual request, one per draft |
| Demo checkout / payments | **Out of pilot** | Keep available; no deposit work |
| `AiPort` / mock | **Extend** | Split enrichment vs planner contracts; mock in CI |
| Field evidence, revisions, rooms, experiences, offers, monthly profiles, master itinerary templates, enrichment jobs, spend caps | **Gap** | New additive migrations |

---

## 4. Physical model for PR1 (concrete FKs and cardinalities)

**Deferred out of PR1 (and out of Phuket pilot v1 unless a named case appears later):** `scheduled_instances`, rooms/units, suppliers/offers, monthly profiles, master itinerary templates, enrichment job tables. No named Phuket pilot row currently requires timed departures beyond place-level duration fields already on activity/attraction details.

### 4.1 Content revision counters (on existing parents)

Add monotonic counters used as optimistic tokens:

| Table | Column | Constraint |
|-------|--------|------------|
| `catalog.places` | `content_revision integer not null default 1` | `check (content_revision >= 1)` |
| `catalog.destinations` | `content_revision integer not null default 1` | same |
| `catalog.experiences` | `content_revision integer not null default 1` | same (new table) |

Every successful canonical field write increments the entity’s `content_revision` by 1 inside the same transaction.

### 4.2 `catalog.experiences` (venue-linked)

| Column | Type / FK | Notes |
|--------|-----------|-------|
| `id` | `uuid` PK | |
| `venue_place_id` | `uuid not null → catalog.places(id)` **ON DELETE RESTRICT** | Host venue (hotel, nightlife venue, etc.) |
| `offering_place_id` | `uuid null unique → catalog.places(id)` **ON DELETE RESTRICT** | When set, this experience **is** that existing place (preserves standalone activity/attraction IDs and public slugs). When null, experience is an additional offering at the venue without its own place row |
| `slug` | `text not null` | |
| `name_en` / `name_ar` | `text not null` | |
| `lifecycle_status` | `catalog.lifecycle_status not null default 'draft'` | Same enum + same transition triggers pattern as places |
| `content_revision` | `integer not null default 1` | |
| timestamps / audit columns | mirror places as needed | |

**Cardinalities**

- `places` 1—\* `experiences` via `venue_place_id`
- `places` 0..1—0..1 `experiences` via `offering_place_id` (at most one experience row mirrors a given place)
- **Unique** `(venue_place_id, slug)`
- **Check:** `offering_place_id is null or offering_place_id = venue_place_id or exists same-destination constraint enforced in Nest + DB check that offering.destination_id = venue.destination_id`

Standalone Phuket activities keep their `catalog.places` row; staff may attach `experiences.offering_place_id = that place` with `venue_place_id` = shared venue or the same place when the activity is its own venue.

### 4.3 `catalog.entity_revisions`

Exclusive parent arc (exactly one FK set):

| Column | FK |
|--------|-----|
| `place_id` | `→ catalog.places(id) ON DELETE CASCADE` nullable |
| `destination_id` | `→ catalog.destinations(id) ON DELETE CASCADE` nullable |
| `experience_id` | `→ catalog.experiences(id) ON DELETE CASCADE` nullable |

**Check:** `(place_id is not null)::int + (destination_id is not null)::int + (experience_id is not null)::int = 1`

| Column | Meaning |
|--------|---------|
| `id` | uuid PK |
| `revision_no` | integer ≥ 1; **unique per parent** e.g. `unique (place_id, revision_no)` (three partial uniques) |
| `base_content_revision` | integer not null — entity `content_revision` when this proposal was created |
| `status` | `draft \| pending_review \| approved \| rejected \| superseded \| stale` |
| `proposed_fields` | `jsonb not null` — map of `field_key` → `{ value, evidenceIds[], classification }` |
| `created_by` / `created_at` | actor |
| `reviewed_by` / `reviewed_at` / `rejection_reason` | on terminal review |

**Cardinality:** parent 1—\* revisions. At most one `pending_review` per parent (partial unique index).

### 4.4 `catalog.field_evidence`

Exclusive parent arc (same three nullable FKs + check = 1).

| Column | FK / type |
|--------|-----------|
| `place_id` / `destination_id` / `experience_id` | exactly one, as above |
| `revision_id` | `uuid not null → catalog.entity_revisions(id) ON DELETE CASCADE` — **required**; FK proves the revision exists |
| `field_key` | `text not null` — dotted keys e.g. `place.name_en`, `place_accommodation_details.check_in_time` |
| `source_id` | `uuid null → catalog.sources(id) ON DELETE RESTRICT` |
| `approved_reference` | `text null` — internal/staff reference when no `sources` row |
| **Check** | `source_id is not null or approved_reference is not null` |
| `classification` | `reported_fact \| verified_fact \| administrator_value \| ai_editorial \| modelled_estimate` |
| `extraction_method` | `text not null` |
| `observed_at` / `verified_at` / `verified_by` | timestamps / uuid |
| `conflict_state` | `none \| conflict \| stale` not null default `none` |

**Binding invariants (DB trigger + Nest validation on create/submit/approve):**

1. Evidence entity FK must equal the revision’s entity FK (same `place_id` or `destination_id` or `experience_id`).
2. When a revision `proposed_fields[fieldKey].evidenceIds` cites an evidence `id`, that row’s `revision_id` must be this revision **and** `field_key` must equal `fieldKey`.
3. Reject cross-entity evidence and wrong-field citations with **400** (do not apply).

**Cardinality:** revision 1—\* evidence; parent 1—\* evidence via denormalized entity FK. Index `(revision_id, field_key)`, `(place_id, field_key)` (+ dest/exp peers).

Keep existing `catalog.entity_sources` for entity-level links; field evidence does not replace it.

### 4.5 `catalog.protected_fields`

Exclusive parent arc (same three FKs + check = 1):

| Column | Meaning |
|--------|---------|
| `field_key` | `text not null` |
| `protected` | `boolean not null default true` |
| `protected_by` / `protected_at` | required when `protected` |
| `release_reason` / `released_by` / `released_at` | set on release |
| **Unique** | partial unique on `(place_id, field_key) where protected` (and peers) |

**Cardinality:** parent 1—\* protection rows (history allowed); at most one **active** protection per `(parent, field_key)`.

### 4.6 Later phases (unchanged intent; not PR1)

Rooms, offers, monthly profiles, transport routes, master itineraries, traveler estimate snapshots — as in the original assessment §4 text, still deferred.

### 4.7 Indexes (PR1)

| Path | Index |
|------|-------|
| Evidence by place field | `(place_id, field_key)` (+ dest/exp peers) |
| Pending revision per place | unique partial `(place_id) where status = 'pending_review'` |
| Experiences by venue | `(venue_place_id, lifecycle_status)` |
| Offering place mirror | unique `(offering_place_id) where offering_place_id is not null` |
| Public places | ensure queries filter **place + destination** published (see §4.8) |

### 4.8 Parent publication checks (public reads) — full ancestry

**Confirmed gap on `6cf72f6`:** `listPlaces` / `getPlaceBySlug` with `publicOnly` filter `p.lifecycle_status = 'published'` but **do not** require destination `published` (`catalog.repository.ts`). An immediate-parent-only check would still leak a place whose **grandparent** is archived.

**Shared SQL predicate** (one function, e.g. `catalog.destination_ancestry_is_public(dest_id uuid) returns boolean`): walk `parent_id` to the root; **every** ancestor including self must be `lifecycle_status = 'published'`. Use the **same** predicate for public **list**, **count**, and **detail**.

| Resource | Visible when |
|----------|----------------|
| Destination | `destination_ancestry_is_public(id)` |
| Place | place `published` **and** `destination_ancestry_is_public(destination_id)` |
| Experience (when exposed) | experience `published` **and** venue place `published` **and** ancestry public for venue’s destination; if `offering_place_id` set, that place `published` too |

**Regression fixture (required):** three-level chain `grandparent → parent → child destination` (or place under child dest): grandparent `archived`, parent `published`, place `published` → public list total **0**, count **0**, detail **404**. Also: unpublished middle parent; fully published chain visible.

Staff hydrate endpoints remain unrestricted by publication.

---

## 5. Lifecycle and role matrix

**Existing editorial lifecycle** (`catalog.lifecycle_status`):  
`draft → pending_verification → verified → approved → published` (+ `rejected`, `archived`).  
Enforced in SQL triggers + `lifecycle.ts`. Operators: draft/pending/rejected only. Administrators/super-administrators: all legal edges. Import creates **draft only**.

**Keep separate dimensions (do not overload lifecycle):**

| Dimension | Who writes | Traveler-visible |
|-----------|------------|------------------|
| Editorial lifecycle | operator / admin per existing rules | only `published` (+ published parents) |
| Job / enrichment state | system + staff | never |
| Field evidence / verification | operator propose; admin approve overrides | never (staff only) |
| Price evidence status | staff / system | via estimate completeness labels only |
| Availability | staff / system | confirmed unavailable excludes; unknown OK with confirmation disclaimer |
| Protected manual override | admin release required | published value stays until released revision |

**Roles:** `customer | operator | administrator | super-administrator` — `identity.app_role` (`20261118000000_init_schemas.sql`, customer added Step 4). Nest authorization required on elevated DB paths (service role bypasses RLS) — keep explicit authz tests.

---

## 6. Existing write paths for protectable fields

Protectable field keys include place/destination editorial columns, category-detail columns, and (PR1+) experience columns. **Every path below must go through a shared write helper** that: locks parent `FOR UPDATE`, skips or rejects active `protected_fields`, increments `content_revision`, and marks conflicting open revisions `stale`.

| # | Path | What it writes today | Entry |
|---|------|----------------------|-------|
| W1 | Admin create place | `places` insert (names, slug, descriptions, destination, category, external_key); lifecycle `draft` | `POST /v1/admin/catalog/places` → `createPlace` |
| W2 | Admin create destination | `destinations` insert including `parent_id`, copy, geo | `POST /v1/admin/catalog/destinations` |
| W3 | Admin PATCH destination | names, descriptions, geo, `parent_id`, featured, etc. (**no place PATCH exists**) | `PATCH /v1/admin/catalog/destinations/{id}` → `updateDestination` |
| W4 | Admin place/destination transition | lifecycle columns only (not content fields) | `…/transition` — still lock row; **does not** bump `content_revision` |
| W5 | Admin cover upload | `media_assets` + `place_media` / `destination_media` | `POST …/cover` — media keys only; bump revision only if cover alt/media field keys are protectable |
| W6 | Admin cover alt PATCH | media alt texts | `updatePlaceCoverAlt` / `updateDestinationCoverAlt` |
| W7 | Admin replace destination tags | `destination_tags` | `…/tags` |
| W8 | **JSON import place** | **Primary content update path:** `places` required+optional columns; **`upsertPlaceDetails`** into `place_accommodation_details` / `dining` / `attraction` / `activity` / `nightlife` / `transport`; tags; `place_ratings`; `entity_sources` | `POST /v1/admin/catalog/import` apply → `CatalogImportWriter.importPlace` |
| W9 | JSON import destination | destination columns + tags + sources | `importDestination` |
| W10 | Admin create experience (PR1 new) | `experiences` insert | new OpenAPI route |
| W11 | Revision approve (PR1 new) | applies `proposed_fields` onto canonical columns/details | new OpenAPI route |

**There is no Admin HTTP PATCH for place rows or category-detail tables on main.** After create, curated place/detail mutation is effectively **import (W8)** until revision APIs exist. Category-detail writes exist **only** inside `upsertPlaceDetails` in `catalog-import.writer.ts` (coalesce-on-conflict updates).

Lifecycle transitions (W4) remain separate from content revisions. Import must continue creating lifecycle `draft` only.

---

## 6a. Lock order and how writes advance revision

**One lock order for every content write and approve/reject/protect/release path:**

1. Lock the **catalog entity** first: `SELECT … FOR UPDATE` on `places` / `destinations` / `experiences`.
2. Only then lock dependent rows: active `protected_fields` for that entity (stable `field_key` order), then the target `entity_revisions` row (and any other revisions updated to `stale`/`superseded`, locked by `id` ascending).
3. Never lock a revision or protected-field row before its parent entity.

Shared `advanceContentWrite(tx, parent, fieldPatch)`:

1. Lock entity (step 1 above).
2. Lock and load active `protected_fields` (step 2).
3. For each field in the patch:
   - If actively protected → **leave canonical value unchanged** unless this call is an explicit **admin release+set** in the same transaction.
   - Record skipped keys in the write result / audit payload.
4. Apply allowed column/detail updates.
5. `content_revision = content_revision + 1`.
6. Lock then set any `draft|pending_review` revisions for this parent with `base_content_revision < new content_revision` to **`stale`**.
7. Write `ops.audit_events` with actor, skipped protected keys, new `content_revision`.

**Import (W8/W9):** same helper per entity inside the existing per-entity transaction; same lock order. `updateIfExists: false` skip path does not bump revision.

**Place transition:** `FOR UPDATE` entity then `UPDATE … AND lifecycle_status = $from` (parity with destinations). Does **not** bump `content_revision`.

**Concurrent import vs approve (required test):** one session approves a pending revision while another runs import `updateIfExists` on the same place. Exactly one wins the entity lock; the loser either applies on the new `content_revision` (import) or sees `base_content_revision` mismatch and returns **409 stale** (approve). Final canonical state must match the winner; no lost protection rows; at most one successful apply.

---

## 6a-bis. Closing the direct-write bypass (Postgres grants)

**Repository evidence:** Step 4 grants `SELECT, INSERT, UPDATE, DELETE` on **all tables in schema `catalog`** to `helm_authenticated` (`20261118220000_step4_database_foundation.sql`). Step 5 RLS then allows operator/admin JWT sessions to update `catalog.places`, destinations, and category-detail tables when lifecycle is curatable (`20261118230001_step5_catalog_rls.sql`, operator curate policies in `20261118232000_step5_import_integrity.sql`). That path **bypasses Nest** revision/protection logic today.

**PR1 closes the bypass with both routing and enforcement:**

| Layer | Rule |
|-------|------|
| **Grants** | `REVOKE INSERT, UPDATE, DELETE` on protectable tables from `helm_authenticated` and `helm_anon`: `places`, `destinations`, all `place_*_details`, `place_tags`, `destination_tags`, `place_ratings`, `experiences`, `entity_revisions`, `field_evidence`, `protected_fields` (keep **SELECT** so RLS read policies still apply). Adjust `ALTER DEFAULT PRIVILEGES` for schema `catalog` so future tables do not re-grant staff DML. Nest elevated/service role retains DML. |
| **Triggers** | `BEFORE UPDATE/INSERT` on places, destinations, experiences, and detail tables: (a) reject changes to columns mapped from actively protected `field_key`s; (b) bump `content_revision` when any content column changes; (c) mark open `draft\|pending_review` revisions `stale`. Lifecycle-only updates (transition) touch only lifecycle columns and must **not** bump `content_revision`. |
| **Helper gate** | Transaction-local `set_config('catalog.content_write_helper', '1', true)` required for content DML via elevated role; trigger raises if content columns change without that setting — forces Nest (and any SQL console using the service role) through `advanceContentWrite` / approve. |
| **New tables RLS** | Staff **SELECT** for operator+; no JWT insert/update/delete (grants revoked); all mutations via Nest elevated role + helper. |

**Tests:** (1) Nest paths as today; (2) **authenticated staff DB role** (`helm_authenticated` + operator/admin JWT claims in the RLS harness) attempting `UPDATE catalog.places` / detail row → **insufficient privilege** (revoke) or trigger failure if privilege were restored; (3) service-role raw `UPDATE` of a protected column without helper config → rejected.

---

## 6b. Atomic revision approval (stale, repeat, overrides, evidence)

`POST …/revisions/{id}/approve` (administrator / super-administrator) in **one transaction**:

1. **Lock entity first**, then lock this revision `FOR UPDATE` (and protected fields) — §6a order.
2. **Repeat approve (recorded result):** if `status = approved`, return **200** with the immutable **`applied_result` jsonb** stored at first success (`appliedKeys`, `skippedProtectedFieldKeys`, `appliedContentRevision`, evidence ids). **Do not re-apply**, even when a **later edit** has advanced `parent.content_revision` beyond `appliedContentRevision`.
3. If `status ∈ {rejected, superseded, stale}` → **409**.
4. If `status ≠ pending_review` (and not approved idempotent case) → **409**.
5. **Stale vs concurrent edit:** if `revision.base_content_revision ≠ parent.content_revision` → set revision `stale`, return **409** `revision_stale` (no canonical writes).
6. **Evidence binding:** validate every cited `evidenceIds` entry — same `revision_id`, matching entity FK, matching `field_key`; reject **400** on cross-entity or wrong-field evidence before any apply.
7. **Protected overrides:** for each key in `proposed_fields`:
   - If active protection exists → do not apply that key; collect `skippedProtectedFieldKeys`.
   - Default `failOnProtected: true` → **409** without mutating canonical data (revision stays `pending_review`).
   - `failOnProtected: false` → audited partial apply of unprotected keys only.
8. Apply remaining values via the content-write helper (sets helper gate, bumps revision once).
9. Set revision `approved`, `reviewed_by/at`, persist **`applied_result`** + `applied_content_revision`; mark other open revisions **`superseded`**.
10. Audit + return `applied_result`.

**Reject:** lock entity then revision; terminal `rejected`; no `content_revision` bump.  
**Release protection:** lock entity then protected row; reason required; clear active protection; bump revision; stale open revisions.  
**Create/submit revision:** lock entity first; set `base_content_revision`; enforce one `pending_review`; validate evidence binding on submit.

---

## 6c. Versioned evidence and price strategy (unchanged commercial intent)

1. Canonical values stay on catalog columns / detail tables / experiences.
2. Proposals land only via `entity_revisions` + `field_evidence`.
3. Classifications as in §4.4.
4. Prices / monthly profiles / offers remain Prompt 2+; #97 demo rates stay parallel.
5. Traveler historical snapshots remain a later concern (`trip_requests` today).

---

## 7. Import workbook columns

**Inventory sheet / CSV (UTF-8):**

```csv
inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key
```

- Required: `inventory_name`, `country`, `city_or_destination`
- `additional_source_urls`: pipe-delimited
- Currency required when `reference_price` set
- Optional Sources sheet: `external_key,source_url,source_type,permission_reference,notes`

Dry-run resolves geo, previews match/create/skip/conflict; apply creates drafts; no publish via import.

---

## 8. Rollout and recovery (existing records and clients)

**Migration ordering (additive):**

1. Prompt 1 — field evidence, revisions, venue→experience (+ scheduled instance stub), RLS/grants, place optimistic concurrency alignment  
2. Prompt 2 — rooms, suppliers/offers, monthly profiles, estimate snapshots (reconcile #97 demo tables)  
3. Prompt 3 — workbook intake storage (batch/row history)  
4. Later — enrichment jobs, master itinerary templates, AI spend ledger  

**Data reconciliation:**

- Preserve all existing `places.id` / slugs / external_keys  
- Standalone activities remain places; optional later map to experiences without breaking public URLs  
- Backfills: deterministic, idempotent, uniqueness checks; no silent publish  
- Feature flags disable new planner/enrichment while public catalog and Bali demo paths keep working  
- Prove: fresh install, upgrade with seed data, disposable restore, both migration modes used in CI  

**Client compatibility:** no OpenAPI breaking changes in Prompt 1; new staff-only endpoints only. Traveler contracts change from Prompt 5/6 onward behind flags.

**Packages reuse:** keep `packages.packages` for curated Build packages. New **master itinerary versions** are separate tables referencing catalog IDs — do not stuff inventory graphs into package `content` jsonb.

**Itinerary reuse:** extend `itinerary_days` / `itinerary_items` with nullable `place_id` / `experience_id` / `offer_id`, start/end times, item_type; add Nest write path with same ownership triggers. Continue using `constraints_json` for questionnaire answers during transition.

---

## 9. Smallest Phuket slice and staff operation

**Slice (~20 staff-selected records, not all 30 curated rows):**

| Type | Count | Must-include cases |
|------|-------|--------------------|
| Accommodations | 5 | ≥1 multi-room/unit; cross-month stay rates |
| Paid activities | 5 | ≥1 multi-offer; shared venue with multiple experiences |
| Attractions | 5 | ≥1 free admission; ≥1 unknown cost |
| Restaurants | 3 | conflicting hours fixture |
| Nightlife | 2 | protected staff edit fixture |

**Primary E2E route:** Phuket-only stay (single destination). Bangkok→Phuket split is **out of this pilot** until Bangkok inventory + transfers are approved (Thailand demo checkout remains a separate #97 track).

**Staff operating loop:**

1. Fill workbook (authorized sources only)  
2. Admin dry-run → apply drafts  
3. Enrichment job (mock first) → field diffs  
4. Review / protect overrides / approve revision → publish parent+children  
5. Enter monthly observations or offer rates (Prompt 2)  
6. Traveler (later): questionnaire → deterministic plan → save draft → **trip request** (no payment)  
7. Measure correction rate per accepted record and useful-plan rate before expansion  

---

## 10. Source permission policy

Per source record, store allowed actions independently:

| Action | Default for partner listing URLs (Booking/Airbnb/Klook/GYG/Maps) | Direct supplier rate sheet | Official tourism / property (authorized) | Wikidata CC0 |
|--------|------------------------------------------------------------------|----------------------------|------------------------------------------|--------------|
| Store URL as identifier | Yes if staff entered | Yes | Yes | Yes |
| Fetch / scrape content | **No** until agreement review | Yes if HELM-supplied file | Only if authorized | Prefer structured API |
| Retain extracted text | No | Yes per retention | Yes per retention | Yes |
| Send to AI model | No | Yes if approved | Yes if approved | Yes |
| Display verbatim to travelers | No | Per contract | Per license | Attribution as needed |

Media rights are a separate decision. Nominatim: do not use for batch enrichment (usage policy). OSM: assess ODbL before any derived DB.

---

## 11. Monthly accommodation and activity pricing methodology

**Accommodation**

- Compare by property, room/unit, year-month, currency, occupancy, pricing basis  
- Prefer authorized supplier rate sheets  
- When permitted comps exist: aim ~5 date-specific observations/month (early/mid/late + weekday/weekend)  
- Backend computes min / mean / max → label **sampled estimate**; version modelled profiles separately with sourced base + approved seasonal assumptions  
- Price each night in its local calendar month; apply mandatory cleaning fee **once per stay** when applicable  
- Missing months stay unknown  

**Activities / transport**

- Offer-level adult/child/group/private/transfer rates; validity; mandatory fees; inclusions  
- Free admission = explicit status; visit may still need paid transfer  
- Flights/transfers: sourced planning estimates when available (pilot may use staff planning estimates, not live GDS)

**Finance (owner sign-off required before commercial use)**

- Deterministic decimal/minor-unit arithmetic + explicit rounding  
- Preserve source currency, FX rate + effective date, price version, included/excluded  
- Proposed **20% gross margin**: traveler EGP = supplier_cost_EGP / 0.80 (example: 60,000 / 0.80 = 75,000) before separate tax/fee treatment  

---

## 12. Sample strict JSON contracts

### Enrichment (AI → staff review)

```json
{
  "$schema": "helm.enrichment.result.v1",
  "entityLocalId": "place:phuket-katathani",
  "proposedFields": {
    "name.en": { "value": "Katathani Phuket Beach Resort", "evidenceIds": ["ev1"], "confidence": 0.92 },
    "checkInTime": { "value": "15:00", "evidenceIds": ["ev2"], "confidence": 0.8 }
  },
  "editorialSuggestions": {
    "description.en": { "value": "...", "evidenceIds": ["ev1"], "kind": "editorial" },
    "description.ar": { "value": "...", "evidenceIds": ["ev1"], "kind": "editorial" }
  },
  "conflicts": [{ "fieldKey": "openingHours", "evidenceIds": ["ev3", "ev4"], "note": "Weekday mismatch" }],
  "missingFacts": ["accessibility.wheelchair", "price.reference"]
}
```

Rules: unknown → null; every factual price/hours/age/safety claim needs `evidenceIds` present in the **supplied** evidence list; no tools; no invented IDs.

### Planning (AI personalization → server validate)

```json
{
  "$schema": "helm.planner.result.v1",
  "selected": [
    { "alias": "stay_a", "offerAlias": "offer_stay_a", "day": 1, "role": "accommodation" },
    { "alias": "act_1", "offerAlias": "offer_act_1", "day": 2, "startLocal": "09:30", "durationMinutes": 180 }
  ],
  "alternatives": [{ "slot": "day2.morning", "alias": "act_2", "reason": "interest:culture" }],
  "unresolvedNeeds": ["child_seat_transfer"],
  "reasons": ["Matched beach + culture tags within transfer budget"]
}
```

Server: membership check vs shortlist, reload catalog, revalidate schedule, reprice; invalid → repair once or deterministic fallback.

---

## 13. Deterministic candidate selection and validation

1. Normalize answers (destination, dates/month flex, nights, party/occupancy, budget rule, interests, pace, constraints)  
2. Retrieve **published** market-eligible Phuket inventory only  
3. Hard filters before score: dates, capacity, age, accessibility, dietary, exclusions, transfer time, confirmed unavailability, budget completeness rule  
4. Score experiment weights 30/25/20/15/10 (interest / budget / editorial / geography / season) + stable tie-breakers + diversity caps  
5. Validate: IDs, parent/child ownership, hours, check-in/out, overlaps, buffers, meal/rest windows, duplicates  
6. Reprice; return valid | incomplete estimate | no-match with blocking constraints  
7. Benchmark with AI **disabled** before Prompt 6  

**Route / transfer feasibility (Phuket pilot):** single-base Phuket; intra-island transfers as duration/buffer constraints from staff planning table (area→area minutes); no multi-gateway flight graph required for v1. Reject plans that violate max daily transfer minutes or overlapping slots.

---

## 14. Likely API and frontend changes (by phase)

| Phase | API | Admin | Flutter |
|-------|-----|-------|---------|
| 1 Catalog integrity | Staff-only evidence/revision endpoints | Diff/review surface (minimal) | None |
| 2 Pricing | Estimate calc + snapshot types | Rate/observation entry | None required |
| 3 Intake | Multip accepts CSV/xlsx | Template download | None |
| 4 Enrichment | Job enqueue/status | Review queue | None |
| 5 Planner | `POST` plan (deterministic) | Master itinerary admin later | Optional flag |
| 6 AI + drafts | Flagged plan + draft write itinerary + trip request | Snapshot view | Build/Surprise gated path; keep demos |

OpenAPI-first from phase 5/6; regenerate TS/Dart clients.

---

## 15. Dependencies and alternatives

| Dependency | Alternative if blocked |
|------------|------------------------|
| Staff Phuket workbook + source rights | Synthetic fixtures only; label results |
| #97 merge | Proceed Prompt 1; isolate demo rates if present |
| OpenAI `gpt-6-luna` project access | Stay mock; evaluate alternate only if access/quality fails |
| Finance margin/FX sign-off | Estimates show cost bands without margin until signed |
| Nest write itinerary | Keep snapshot-only in `constraints_json` temporarily (worse long-term) |

**Relative complexity / order:** Assessment (done) → Catalog integrity **High** → Pricing **High** → Intake **Medium** → Enrichment **High** → Deterministic planner **High** → AI personalization **High** → Release **Medium–High**.

---

## 16. Model ID, Structured Outputs, rates (official sources, 2026-12-02)

Verified from [GPT-6 Luna model card](https://developers.openai.com/api/docs/models/gpt-6-luna) and [Pricing](https://developers.openai.com/api/docs/pricing):

| Item | Value |
|------|-------|
| Model ID | `gpt-6-luna` |
| Structured Outputs | Supported (`structured_outputs`) |
| Responses API | Supported |
| Standard text | **$0.10 / 1M input**, **$0.50 / 1M output** |
| Cached input | $0.01 / 1M |
| Context | ~1.05M; max output 128k |
| Reasoning tokens | Supported — count in measured output |

**Pilot cost assumptions (token-only, no cache discount, one call/op):**

| Scenario | Tokens | Approx cost |
|----------|--------|-------------|
| 20 enrichment calls × (2k in + 700 out) | — | ~**$0.011** |
| 6,000 planner calls × (5k in + 1.5k out) | — | ~**$7.50** |
| Proposed first live allowance | Cap | **$5** app-enforced + prepaid min purchase note |

Reconfirm pricing, project access, and retention settings immediately before any authorized live test. Include retries, reasoning tokens, extraction, and staff time separately.

---

## 17. Deposit wording vs verified offer (reconciliation)

**Conflict in product prose:** “50% deposit before supplier confirmation” vs “no payment on unverified estimates.”

**Pilot decision (binding for this program):**

- Pilot ends at **manual `trip_requests`** — **no deposit, no payment, no chatbot**  
- Traveler sees estimate completeness + “supplier confirmation required”  
- **Later payments phase:** accept deposit only against a **staff-verified offer revision** that the customer re-accepts; unverified planning estimates never become chargeable  
- Until finance/ops define deposit %, basis (estimate vs confirmed offer), and refunds, keep 50% as a **proposal only**, not an implemented rule  
- Separate follow-up: enforce intended demo-booking uniqueness (different quote same draft) — out of Prompt 1  

---

## 18. Owner decisions required

| Gate | Decision |
|------|----------|
| Before migrations | Approve place↔experience mapping; revision/publish behavior; #97 = parallel demo; Phuket-only route scope |
| Before real intake | Provide ~20-row Phuket workbook; name source-rights + catalog reviewers; allowlist retain/AI/display |
| Before commercial estimates | Budget inclusions, occupancy, FX freshness, fees, rounding, 20% margin, incomplete-budget UX |
| Before live AI | Model `gpt-6-luna`, retention, $5 cap, free quota (proposed 3 gens/period), eval gates, ops owner |
| Before payments / expansion | Deposit/refund on verified offer only; booking uniqueness; Bangkok/Krabi readiness gates |

---

## 19. Revised first implementation PR scope (Prompt 1) — revision B

**Branch from:** clean `origin/main` worktree (not `feat/bali-add-another-stay`).  
**Title intent:** Catalog integrity, field provenance, venue experiences, parent ancestry publication.

### In scope

Agreed scope from revision A, plus revision B protocol hardening:

1. Migrations §4.1–4.5, §4.7; **no** `scheduled_instances`
2. Shared content-write helper; **lock entity before** revisions/protected fields (§6a)
3. **Grant revoke + triggers + helper gate** closing JWT/staff direct DML bypass (§6a-bis)
4. Public **full destination ancestry** for list, count, and detail (§4.8)
5. Staff HTTP API in OpenAPI + TS/Dart client regen (same routes as revision A)
6. Evidence rows **require** `revision_id`; entity/field must match citing proposal (§4.4, §6b)

### Out of scope

Unchanged: scheduled instances, rooms/offers/monthly profiles, #97, spreadsheet intake, enrichment/AI, planner, Flutter, payments, traveler experience APIs.

### Acceptance checks (revision B)

- [ ] Migrations apply on empty DB and upgrade from pre-PR1 main (CI reproducibility green)
- [ ] Existing place/destination IDs and slugs unchanged
- [ ] Import dry-run unchanged; apply skips protected keys, bumps `content_revision`, stales open pending revisions, never publishes; category-detail keys honored
- [ ] **Lock order:** entity locked before revision/protected-field locks on import, protect, approve, reject, release
- [ ] **Concurrent import vs approve** on same place: one winner; loser is consistent stale/409 or import-after-approve; no clobbered protections; invariant assertions pass
- [ ] Approve success stores `applied_result`; **retry approve after a later content edit** returns the **same recorded `applied_result`** (200) without re-apply
- [ ] Approve when `base_content_revision ≠ content_revision` → revision `stale`, 409, no canonical writes
- [ ] `failOnProtected: true` (default) blocks approve; release then approve applies
- [ ] Evidence create/submit/approve rejects **cross-entity** and **wrong-field** citations (400); `revision_id` FK required
- [ ] **Direct-write bypass closed:** `helm_authenticated` staff role cannot `UPDATE`/`INSERT` protectable catalog tables (privilege revoked); Nest paths still succeed; service-role content update without helper gate rejected by trigger
- [ ] Public place **list, count, and detail** share ancestry predicate; **three-level** fixture (archived grandparent → published parent → published place) hidden on all three; fully published chain visible
- [ ] OpenAPI staff routes present; api-client-ts and api-client-dart regenerated; regen CI green
- [ ] Nest authz: anon/customer denied; operator vs admin on approve/protect; RLS harness covers authenticated staff DB role
- [ ] `transitionPlace` optimistic `from` parity with destinations; no `content_revision` bump on lifecycle-only transition
- [ ] No scheduled_instances; no paid OpenAI; no Flutter/UI characteristic changes

---

## 20. Wait for review

Approve **revision B** protocol (§4.4, §4.8, §6a, §6a-bis, §6b) and acceptance checks (§19) before any Prompt 1 migrations or implementation.
