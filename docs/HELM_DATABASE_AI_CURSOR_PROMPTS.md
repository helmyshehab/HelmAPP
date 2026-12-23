# HELM Database and AI Planner Build Plan

HELM chooses the inventory. Staff approve the facts and offers that travelers can see. The backend decides which options fit, builds and validates the schedule, and calculates the price. AI helps staff turn authorized evidence into structured drafts and helps travelers personalize feasible plans.

Start with a **single Phuket pilot**. Prove that an inventory row can move from spreadsheet to approved catalog to a validated, priced itinerary and a manual booking request. Before expanding destinations, measure how much staff correction each enriched record needs and how often the planner returns a useful result.

## Starting point on main

- The reviewed baseline is `6cf72f6`. HELM already uses Supabase Postgres, Auth and Storage, NestJS with Drizzle, an OpenAPI contract with generated clients, Next.js Admin and web, and Flutter. Reconfirm the baseline in Cursor before making changes. [HELM main](https://github.com/helmyshehab/HelmAPP/tree/6cf72f6)
- `geo` holds canonical geography. `catalog.destinations`, `catalog.places`, category details, tags, media, `catalog.sources`, `catalog.entity_sources`, `catalog.import_runs`, and `ops.audit_events` provide the catalog foundation. The existing JSON importer has dry-run, external keys, draft-only creation, and controlled updates. Entity-level source links are a starting point for field-level evidence. [Catalog migrations](https://github.com/helmyshehab/HelmAPP/tree/6cf72f6/supabase/migrations) · [Catalog import](https://github.com/helmyshehab/HelmAPP/blob/6cf72f6/docs/CATALOG_IMPORT.md)
- `pricing.price_records` and `pricing.currencies` provide pricing primitives. Current Bali quoting is demo-specific. Thailand planning is merged, while the proposed Thailand demo checkout and Admin rate management live in #97 at the reviewed baseline. Compare that work with the proposed pricing model before adding tables or adopting its fixtures. [PR #97](https://github.com/helmyshehab/HelmAPP/pull/97)
- HELM already has private drafts and itinerary rows, booking requests with a one-request-per-draft rule, simulated bookings, and staff confirmation workflows. The demo checkout code reuses a booking for the same draft and quote. The different-quote case is a documented follow-up. Scope any fix to the intended booking invariant and audit existing rows before enforcing it. [Trip modules](https://github.com/helmyshehab/HelmAPP/tree/6cf72f6/services/helm-backend/src/modules/trip_builder) · [Booking follow-up](https://github.com/helmyshehab/HelmAPP/pull/99)
- Flutter has the Build questionnaire, a shared Trip Preview, and the deterministic **Surprise me** entry. The backend has an `AiPort`, a mock adapter, and an empty `AiModule`. The pilot can reuse these seams and keep the current flows available while the new path is gated. [Flutter Build](https://github.com/helmyshehab/HelmAPP/tree/6cf72f6/apps/helm_mobile/lib/build) · [Backend AI port](https://github.com/helmyshehab/HelmAPP/blob/6cf72f6/services/helm-backend/src/infrastructure/ports/ai.port.ts)

## Database design

Treat these relationships as the proposal for the read-only assessment. Approve physical tables after comparing them with the existing schema and real Phuket fixtures.

```text
Country / city / area -> curated destination -> catalog place
Catalog place -> accommodation details -> room or rentable unit
Catalog place -> hosted experience -> scheduled event or departure
Experience / room / transport route -> commercial offer <- supplier
Room or rentable unit -> rate observations -> monthly rate profile versions
Offer -> price versions / valid periods / restrictions / mandatory fees
Catalog field or rate observation -> evidence -> authorized source
Import batch -> import row -> enrichment attempt -> proposed field changes
Master itinerary version -> route stops -> day slots -> approved inventory IDs
Traveler draft -> itinerary days and items -> estimate snapshot -> booking request
```

- **Inventory identity.** Reuse `catalog.places` for a physical venue or property. One Phuket venue can host several experiences, with multiple supplier offers for each experience. Map existing standalone activities explicitly and preserve their IDs and public slugs. Keep scheduled departures separate from recurring schedules. Give transport its own origin, destination, timing, and pricing basis. Add supplier mappings when needed with unique `(supplier_id, external_id)` keys per entity type.
- **Relational constraints.** Use typed columns for relationships, price inputs, validity, capacity, and anything used in eligibility queries. Use targeted, schema-validated JSON for import payloads, evidence proposals, and immutable snapshots where the shape genuinely varies. Require foreign keys for new canonical relationships. Compare composite foreign keys, explicit association tables, and constrained references wherever an offer must belong to the selected experience or a room must belong to the selected property. Index query paths demonstrated by the pilot. Preserve historical references when catalog items are archived.
- **Publication and evidence.** Keep editorial lifecycle, job state, field evidence, price status, and availability as separate dimensions. Store field evidence with a typed field key, source or approved reference, observation and verification timestamps, extraction method, reviewer, classification, and conflict/stale state. Distinguish reported facts, verified facts, administrator values, AI editorial suggestions, and modelled estimates. Keep canonical values separate from proposed observations. For a live record, re-enrichment opens a reviewable revision. A transactional approval and publish applies the reviewed revision, with a revision check to protect newer manual edits. Audited manual overrides remain protected until an authorized reviewer explicitly releases them.
- **Access and recovery.** Preserve the existing operator and administrator role split. Require API-level authorization alongside RLS, including explicit tests for services that use elevated database credentials. Public queries and planner retrieval require published parent and child records wherever applicable. Use additive migrations, deterministic backfills with uniqueness and reconciliation checks, and a release sequence that can disable the feature while existing readers keep working. Prove fresh installation, upgrade from existing data, seeded restore in a disposable environment, and compatibility with both migration modes already used by the repo.
- **Historical correctness.** Save candidate and price revision references with a generation or estimate where necessary for reproducibility. A submitted request keeps the actual itinerary and estimate as an immutable snapshot. Before returning a current recommendation or submitting a request, recheck publication, hard constraints, and applicable rate validity. Historical requests can still display their snapshot after catalog changes with the appropriate historical status.

### Pricing contract

Maintain separate states for price evidence, estimate completeness, quote expiry, and availability. A monthly estimate can be usable when availability is unknown and the UI says supplier confirmation is required. Confirmed unavailability excludes the candidate. An unknown required service cost makes the total incomplete and ineligible for a verified hard-budget match.

- **Accommodation.** Compare rates by property, room or whole unit, year/month, currency, occupancy and pricing basis. Include taxes and fees, meal plan, cancellation, lead time, evidence, observation count, methodology, and verification date where applicable. Use authorized supplier rate sheets first. When permitted comparable quotes are available, aim for roughly five date-specific observations per month across early, middle, late, weekday, and weekend dates. The backend computes min, mean, and max from comparable observations. Label the result a sampled estimate. Version modelled profiles separately and require a sourced base rate and approved seasonal assumptions. Missing months can stay unknown. Price each night in its local calendar month and apply a mandatory cleaning fee once per stay when applicable.
- **Activities and transport.** Store offer-level adult, child, group, private, or transfer rates as applicable. Capture validity, currency, units, tiers, mandatory fees, inclusions and source. Price flights and transfers from sourced planning estimates when available. Free attraction admission has its own status. The visit may still require a paid transfer or optional experience.
- **Finance.** Use deterministic decimal or minor-unit arithmetic with an explicit rounding policy. Preserve source currency, FX rate and effective date, price version, included and excluded components, and per-person and group totals. Keep optional personal spending separate. The proposed 20% gross margin means EGP 60,000 / 0.80 = EGP 75,000 before any separately approved tax and fee treatment. Margin, FX source, taxes, fees and rounding require product or finance sign-off before commercial use.
- **Booking boundary.** The proposal mentions a 50% deposit before supplier confirmation and also rules out payment based on unverified estimates. The pilot ends at the existing manual booking request. Design a later offer revision and customer reacceptance flow with operations. Decide deposit timing, its price basis, and refund terms before touching payments.

### Workbook contract and pilot dataset

Use UTF-8 CSV and `.xlsx` with the same `Inventory` columns. Use an optional `Sources` sheet or companion CSV when many sources require independent rights notes. This is a template specification for Cursor to generate during intake implementation.

```csv
inventory_name,country,city_or_destination,inventory_type,category,official_url,booking_url,airbnb_url,klook_url,getyourguide_url,google_maps_url,additional_source_urls,admin_notes,recommendation_priority,reference_price,currency,external_key
```

Only `inventory_name`, `country`, and `city_or_destination` are required. Accept country names and ISO codes with deterministic resolution. Normalize text for matching while retaining the entered display name. Resolve ambiguous places or types through review. `additional_source_urls` is a pipe-delimited list. The optional `Sources` sheet uses `external_key,source_url,source_type,permission_reference,notes`; require `external_key` for this join. Treat reference prices as staff-provided evidence and currency as required when a reference price is supplied. Use reviewable import-generated keys for rows without one and keep source identity stable across retries.

Ask staff to select roughly **20 Phuket records** across five accommodations, five paid activities, five attractions, three restaurants and two nightlife venues. Include a shared venue with multiple experiences, an activity with multiple offers, a cross-month stay, different units, an explicit zero admission cost, an unknown cost, a conflicting opening time, and a protected staff edit. Use synthetic fixtures for destructive, retry and conflict tests. Staff select and approve any real data used in staging.

### Sources and operating cost

- Start with direct supplier rate sheets supplied for HELM’s use, then official property or tourism material where collection, storage, AI processing and display are authorized. Use a per-source policy that records the allowed actions, attribution, retention, and reviewer. Store partner URLs as identification references where permitted. A Booking.com, Airbnb, Klook, GetYourGuide or Maps link by itself carries no permission to collect or redistribute content. Review the applicable agreement before enabling each adapter. Media rights are a separate decision. [Booking.com terms](https://www.booking.com/content/terms.html) · [Airbnb terms](https://www.airbnb.com/help/article/2857) · [Google Places policies](https://developers.google.com/maps/documentation/places/web-service/policies)
- Wikidata structured data is a candidate for geographic identifiers and cross-checks under CC0. Where HELM considers OpenStreetMap, assess ODbL attribution and share-alike obligations for the intended use. Treat the public Nominatim service’s usage limits separately from the dataset license and avoid relying on it for batch enrichment. Apply the same rights review to any open geographic feed or free-tier search provider. [Wikidata licensing](https://www.wikidata.org/wiki/Wikidata:Licensing) · [OpenStreetMap license](https://www.openstreetmap.org/copyright) · [Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/)
- Start the approved API evaluation with `gpt-6-luna` if HELM’s project has access. The official model card lists Responses API Structured Outputs and standard rates of **$0.10 input and $0.50 output per million tokens** as checked December 2, 2026. Keep the model configurable and compare alternatives only if quality or project access warrants it. Use strict JSON Schema plus application-level checks. Confirm current pricing, project access and retention settings immediately before the authorized live test. [GPT-6 Luna model card](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) · [Data controls](https://developers.openai.com/api/docs/guides/your-data)
- At those standard rates, **20 enrichment calls** at 2,000 input and 700 billed output tokens each would cost about **$0.011**. **6,000 planner calls** at 5,000 input and 1,500 billed output tokens each would cost about **$7.50**. These are token-only scenarios with one call per operation and no cache discount. Include reasoning tokens in measured output and count retries, fallbacks, extraction, search, hosting and staff review separately. Track cost per accepted record and valid plan. Proposed first live allowance is **$5**, with a transactionally enforced application cap and a separate decision to raise it. OpenAI currently lists a $5 minimum initial prepaid purchase. [Model rates](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Prepaid API billing](https://help.openai.com/en/articles/8264644-setting-up-and-managing-prepaid-billing)

## Delivery order

1. **Assessment · Medium.** Approve the physical data model, compatibility plan, owners, and pilot scope.
2. **Catalog integrity and provenance · High.** Preserve existing IDs and lifecycle behavior. Prove authorization, import compatibility, and draft revision safety.
3. **Pricing and offers · High.** Prove unknown and expired prices, occupancy, price units, cross-month stays, and reproducible estimates before planner work.
4. **Spreadsheet intake · Medium.** Prove dry-run, deduplication, partial failures, repeatable apply, and reviewable row history.
5. **Enrichment and Phuket pilot · High.** Prove evidence-backed proposals, staff review, and measured extraction quality using the Phuket worksheet.
6. **Deterministic planner · High.** Generate, validate, and price an itinerary with the AI provider turned off.
7. **AI personalization and traveler flow · High.** Prove controlled improvements over the deterministic baseline, private draft persistence, customization, and manual request submission.
8. **Release and expansion · Medium to high.** Verify staging end to end, run the expanded evaluation, and expand inventory only where the pilot demonstrates repeatable quality and operations capacity.

## Copy-ready Cursor prompts

Paste **Prompt 0** with the original HELM specification and this plan. Use each later prompt with the approved assessment and the preceding phase’s results. Keep each phase in a reviewable change set. The text inside each block is intended to be copied.

### Prompt 0 — Read-only assessment

```text
Act as a senior Postgres and NestJS architect for HELM. Read the attached HELM specification and build plan. Perform a read-only assessment against the current origin/main. Record the commit reviewed and the working tree state. Inspect repo instructions, SQL migrations and policies, Drizzle schema and repositories, catalog JSON import and Admin review, public catalog, pricing, packages, Build and Surprise me, drafts and itinerary persistence, trip requests, demo checkout and the existing AI port. Check current PR #97 status and discuss overlap with any new rates. Keep this phase read-only. Return the assessment before any implementation, packages, database changes or paid calls.

Return confirmed findings with file and migration references, then proposed decisions and unresolved questions. Include a reuse/extend/gap matrix, physical ERD with cardinality and constraints, lifecycle and role matrix, versioned evidence and price strategy, import workbook columns, and a rollout and recovery plan for existing records and clients. Call out migration ordering and data reconciliation, query indexes and expected retrieval paths, historical snapshots, concurrent-write invariants, and how the existing packages and itinerary tables should be reused. Distinguish repository evidence from any observed staging state.

Specify the smallest Phuket slice and how staff will operate it. Include source permission policy, monthly accommodation and activity pricing methodology, sample strict JSON contracts for enrichment and planning, deterministic candidate selection and validation, a route and transfer feasibility approach, likely API and frontend changes, dependencies and alternatives, test gates, relative complexity and order. Verify model ID, Structured Outputs, availability and rates from current official sources. Show pilot and monthly cost assumptions and owner decisions for sources, pricing, payments, AI budget and rollout. Reconcile the 50% deposit wording with the requirement for a verified offer before payment. End with the exact first implementation PR scope and acceptance checks, then wait for review.
```

### Prompt 1 — Catalog integrity and field provenance

```text
Implement the approved catalog and field-provenance slice only. Use versioned additive Supabase SQL migrations and the existing NestJS/Drizzle structures. Retain geo IDs, destination and place identities, existing slugs, taxonomy, category details, media, lifecycle, JSON import behavior, and public contracts. Model the minimum required venue-to-experience and scheduled-instance relationships. Preserve existing standalone activities and their references. Keep AI job state and data verification separate from editorial publication.

Implement typed field evidence, auditable review decisions, protected manual overrides and proposed revisions. Review and apply against the expected catalog revision transactionally. Preserve current published values through a fresh enrichment or a rejected review. Enforce parent-child scope, constraints, uniqueness, and least-privilege grants in Postgres, with explicit NestJS authorization on elevated paths. Choose indexes from actual public, planner and staff access patterns. Keep source snapshots private and retain them only as the approved rights policy permits.

Demonstrate clean migration replay and an upgrade with existing data. Test duplicate identity, invalid hierarchy and references, stale revisions, concurrent approval versus staff edit, archived or unpublished parents and children, and anonymous/customer/operator/admin access. Check public and import regressions and show a representative query plan. Report new constraints, data verification and the safe rollout order. Limit the change to this reviewed slice.
```

### Prompt 2 — Offers, monthly rates and estimates

```text
Implement the approved pricing slice on the migrated catalog. Reuse pricing.currencies, pricing.price_records, existing quote components and any compatible work from PR #97 where their semantics match. Preserve demo quote and booking compatibility. Model rooms or rentable units, minimal supplier/offer links, offer rate versions and comparable accommodation observations and monthly profiles. Keep traveler-facing planning estimates distinct from supplier confirmation, sale offers and simulated quote data. Validate ownership of selected room, experience and offer relationships.

Build deterministic group and per-person estimate line items with explicit currency, units, occupancy, valid periods, mandatory fees, taxes status, approved FX references and pricing provenance. Calculate by local night across month boundaries with half-open stay dates. Handle adult/child rates, unit versus room prices, free admission, separately charged transport, one-time fees and missing components. An unknown required price produces an incomplete result. Treat expired rates and confirmed unavailability according to the approved eligibility policy. Persist an immutable estimate snapshot or the approved equivalent with the exact input and calculation versions. Any approved margin and rounding rules belong in the backend configuration and tests.

Add database and calculation tests for boundaries, non-comparable observations, overlapping effective rates, concurrent changes, stale quotes and versioned recalculation. Demonstrate that editing a current rate changes a fresh estimate and preserves earlier submitted snapshots. Keep external supplier requests and payment changes outside this phase. Report fixtures and checks, then stop at the pricing gate.
```

### Prompt 3 — Excel and CSV intake

```text
Implement staff spreadsheet intake through HELM's existing Admin import entry and catalog import services. Provide a usable UTF-8 CSV example and .xlsx template from the approved workbook contract. Accept the three required identifiers and optional fields, handle multiple sources and preserve original row numbers and values in the review context. Reuse the existing JSON dry-run and catalog validation semantics. Add only the storage required for batch and row history and idempotent retries.

Dry-run resolves geography, validates fields and currency, and previews matches, creates, skips and conflicts without applying catalog changes. Match exact external keys or approved supplier IDs first. Use names, aliases and geography only to propose ambiguous matches for staff review. Repeating an import or two concurrent apply requests must not duplicate a canonical record. Approved apply creates drafts and preserves existing canonical fields unless the staff action authorizes a reviewable change. Support partial progress and retrying failed rows. Apply the existing administrator permission and audit actor, counts and decisions.

Bound file size, decompression, sheets, rows, cells and source URL counts. Parse supported literal cell values, reject formula inputs and sanitize any later spreadsheet export. Reject macros and unsupported formats. Add fixtures for BOM, Arabic text, quoted commas and newlines, decimal variation, duplicate rows, unknown city, rejected formula, partial failure, concurrent replay, and existing JSON imports. Demonstrate dry-run and two repeat applies on disposable data, then report outcomes.
```

### Prompt 4 — Authorized enrichment and the Phuket pilot

```text
Build a staff-only enrichment workflow on top of the approved catalog, intake and price evidence. Begin with synthetic fixtures and staff-supplied authorized material. Implement a source policy that independently governs retrieval, retention, sending content to a model and display. Treat partner listings as identification references when permitted. If authorized evidence is unavailable, surface a review task. For any enabled HTTP adapter, use reviewed allowlists and outbound restrictions, check DNS and redirects against internal addresses, and enforce content, size and time limits. Treat document content as data and keep model calls tool-free.

Use the existing AI adapter boundary with separate typed enrichment and planner contracts. The enrichment input contains a single resolved inventory entity, its type schema, field allowlist, and compact, permitted evidence referenced by local IDs. The strict output has proposed fields indexed by approved field key, evidence references, conflicts, missing facts and separately typed editorial suggestions. Verify evidence IDs and factual claims against the supplied material. Unknown facts stay null. Produce reviewable English and Arabic descriptions, taxonomy suggestions and suitability guidance. Require documented evidence for prices, hours, availability, age, accessibility, safety and official ratings. A field lacking evidence stays unresolved.

Implement resumable per-row jobs with a stable input fingerprint, leases or equivalent concurrency protection, bounded attempts, timeout and status history. Build a small Admin review surface for field diffs, sources, failures, conflicts, overrides and approval. Use transactional, revision-checked publication. Test mock-only end to end first. With staff-provided Phuket inventory and authorized access, report field accuracy, conflicts, manual correction rate, Arabic and English editorial quality, duplicate resolution, latency and cost per accepted record. Keep real provider use off until the owner approves the provider, source policy and budget. A missing staff worksheet or authorization is a pilot dependency, so label fixture results accordingly.
```

### Prompt 5 — Deterministic planner and itinerary validation

```text
Build a server-side Phuket planner that can produce a complete plan with AI disabled. Reuse shared catalog queries, trip contracts and approved pricing. Define typed normalized answers for destination or help-me-choose, dates or month/flexibility, duration, party and room occupancy, budget and inclusions, prioritized interests and travel style. Derive trip nights consistently and reject conflicting inputs. Collect conditional departure, child age-band, room, pace, dietary and accessibility requirements as needed. Share a mapped interest taxonomy with Build and existing catalog tags.

Retrieve only current published, market-eligible records. Apply mandatory filters before scoring, including dates, room capacity, age, accessibility, dietary requirements, explicit exclusions, travel time, confirmed unavailability and the applicable budget rule. For mandatory safety, accessibility and age facts, require eligibility evidence or surface the need for verification without presenting the item as compliant. Rank eligible stock with configurable interest, budget, editorial quality, geography and season weights, stable tie breakers and diversity. Treat 30/25/20/15/10 as an experiment. Show indexed query plans for representative shortlist queries. Bound candidates by slot and overall. Reuse the best-fitting versioned master itinerary where appropriate, referencing approved inventory IDs.

Validate canonical IDs and relationships, route and transfer feasibility, local dates and hours, check-in/out, occupancy, overlaps, activity duration, required buffers, meal and rest windows, and duplicates. Reprice on the backend. Return a valid plan, clearly incomplete estimate or explicit no-match with the constraints that prevent a result. Do not count an incomplete estimate as a hard-budget match. Test no published stock, unknown restrictions, cross-month rates, expired prices and route changes. Record the deterministic benchmark with the AI adapter disabled before adding AI personalization.
```

### Prompt 6 — AI personalization, private drafts and booking requests

```text
Add the approved AI planning path behind a server-side rollout flag, using the existing Build questionnaire, Surprise me and shared Trip Preview where they fit. Use a mock adapter in local development and CI. Require a registered user for the new planner. Keep the current demo paths available during rollout. Define any new HTTP contracts first in packages/openapi/openapi.yaml and regenerate both clients.

Send normalized preferences, compact master itinerary slots and eligible candidate aliases with scheduling facts, estimated cost bands and restrictions. Keep personal identifiers, payment data and sensitive raw notes out of requests. Ask for strict structured output with selected candidate and offer aliases, stop and day slots, start times and durations, alternatives, reasons and unresolved needs. Give the planner no external tools. Validate the exact shortlist membership and complete itinerary independently, reload authoritative data and reprice before returning results. On invalid output, try deterministic repair and at most one bounded regeneration when useful, then use the validated deterministic fallback or return the limitation. Never present invalid IDs, an incorrect total, or an unverified availability claim as accepted output.

Reuse private drafts and itinerary rows with an owner-checked transactional save. Keep deterministic edits such as replacing a stay or activity on the backend, with revalidation and repricing. Support targeted day regeneration with quotas and request version checks. Use the existing trip-request workflow for the pilot. Persist the validated itinerary and estimate as a request snapshot with idempotent submission. Show estimated EGP totals, inclusions, missing prices and the supplier confirmation state in the UI. Add no deposit, payment or chatbot. Test origin-to-preview, save/reopen, edits, stale responses, model timeout/refusal, fallback, ownership and request replay in Flutter and NestJS.

Enforce bounded tokens, retries and per-user generation quotas. Reserve worst-case cost atomically in Postgres before outbound calls, reconcile billed usage, and include retries and concurrent jobs. Handle unknown billing on timeouts conservatively. Track provider/model/prompt versions, request type, tokens, latency, outcome and cost without logging full prompts. Invalidate caches on relevant catalog, rate, template, scoring and model changes. Keep personalized results owner-scoped. Demonstrate quota enforcement across parallel requests and the kill switch before live use.
```

### Prompt 7 — Release gates and expansion

```text
Prepare the Phuket pilot for release. Run the repo's existing migration reproducibility, RLS, database integrity, backend, web/Admin, OpenAPI codegen and Flutter checks. In an approved staging environment, trace a staff-selected workbook row through dry-run, enrichment, revision review, publication, traveler generation, validated estimate, save/reopen, deterministic edit and manual request submission. Verify Admin sees the immutable snapshot. Demonstrate feature flag rollback and verify current staging app and backend revisions. Use approved synthetic or staff-vetted data.

Expand the evaluation to approximately 100 representative itinerary scenarios before broad rollout. Cover exact and flexible dates, solo/family/group, Arabic and English, per-person and group budgets, accessibility and age constraints, no-match and incomplete pricing, supplier unavailability, stale and withdrawn inventory, prompt injection in source material, concurrent replay, and provider outage. Compare acceptance, personalization, latency and actual cost per valid plan against the deterministic baseline. Require zero accepted invalid inventory references, money calculation errors, hard-constraint violations, stale publication leaks and cross-user data leaks. Report coverage and approval thresholds for qualitative metrics.

Write the operating runbook for review queues and stale evidence, allowed-source changes, backup and restore, data reconciliation, and spend caps. Keep refresh intervals configurable and start with manual targeted refresh. Propose Bangkok and Krabi expansion only when evidence, rates, scheduling and staff review meet the pilot gates. Document future supplier adapter boundaries and a separate paid Trip Mode companion for paid, arrived travelers on active trips. Keep those capabilities in the roadmap. Return release evidence, unresolved decisions and an explicit recommendation on rolling out the next destination.
```

## Decisions to settle before their dependent phases

- **Before migrations.** Approve canonical place and experience mapping, publication/revision behavior, what #97 contributes, and the pilot’s supported inventory and route scope.
- **Before real data intake.** Provide the chosen Phuket inventory, assign source-rights and catalog reviewers, and approve which sources can be retained, sent to AI, and displayed.
- **Before commercial estimates.** Define budget inclusions, occupancy assumptions, FX and rate freshness, mandatory fees, rounding, and gross margin rules. Confirm how incomplete budgets should appear.
- **Before live AI.** Approve model and retention settings, first spend cap, the proposed free quota of three full generations per configurable period, evaluation gates, and operating ownership.
- **Before payments or broader rollout.** Resolve deposit and refund policy, revised-offer approval, the intended uniqueness rule for bookings, and readiness criteria for expanding beyond Phuket.
