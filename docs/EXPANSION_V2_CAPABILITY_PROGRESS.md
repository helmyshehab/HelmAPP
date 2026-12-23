# HELM expansion V2 capability and progress

## Current handoff

The adapter was committed as `ccaba5f` on `codex/expansion-v2-research-main`, based on `origin/main` at `1d031076`. The original Cursor worktree and its uncommitted files were preserved. The earlier baseline and capability notes below describe that original worktree.

Run the research-only preview from `services/helm-backend` with `node --import tsx scripts/expansion-research-dry-run.ts`. It writes its reports to `data/research/out/` by default. For an identity-aware preview, set `HELM_EXPANSION_IDENTITY_DATABASE_URL` to a migrated, disposable local database named `helm_qa_*`. The loader uses a read-only transaction and indexes canonical place keys, approved non-supplier mapping keys, and normalized names. Name matches remain review suggestions. This loader does not infer trust from website URLs or translate supplier tokens or protected pricing records. Production-compatible adapters and evidence-backed enrichment remain separate work.

On this baseline, all 20 research and existing import tests passed, as did backend type checking. The read-only preview was run against a fresh UTF-8 PostgreSQL database with repository migrations, seed, and one synthetic matching place. It indexed five catalog places, retained the synthetic place's ID, reported one skip and 618 blocked proposed creates, and left zero records applicable. Catalog row counts were unchanged. This was a synthetic identity test, not a reconciliation against the staging catalog.

To reproduce that database check, set `HELM_EXPANSION_TEST_SERVER_URL` to a loopback PostgreSQL connection to the `postgres` maintenance database. Use a local development server whose role can create databases and apply the repo's migrations. From `services/helm-backend`, run:

```sh
node --import tsx --test test/expansion-research-identity.integration.test.ts
```

The test creates a unique UTF-8 `helm_qa_*` database, applies the plain PostgreSQL migrations and seed, adds a synthetic place and approval examples, and compares full place and identity-mapping snapshots before and after the read-only preview. It drops only the test database it created. Without the local server URL the test reports a skip. The JSON output includes the identity counts so a subsequent run can compare them directly.

The committed test reproduced five indexed places, one identity link, one skip, and 618 blocked proposed creates across 1,015 records, with zero applicable. It excluded the unapproved identity key and verified that the catalog snapshots matched exactly. All 21 tests passed with zero skips when it ran alongside the research adapter and catalog import tests.

The exact-unit accommodation evidence and pricing batch is described in [Accommodation batch](#accommodation-batch-exact-unit-evidence-and-pricing) below. It was built on `356d25c` and committed as `f16b8d5`. The admin API, manual override workflow, and guarded unit-rate ingest are described in [Admin batch](#admin-batch-unit-evidence-api-manual-overrides-and-rate-ingest), built on `f16b8d5`.

Checkpoint for the versioned research adapter. This is not a publication, verification, or release record. No shared database was changed.

## Baseline

| Item | Evidence |
|---|---|
| Worktree | `C:\Users\DELL\Desktop\HelmAPP` |
| Branch | `feat/expansion-v2-research-adapter` |
| Commit | None for this batch. Branch points at `764ad4af243ca46fa337b989b6373e8675067f1a` (`feat(phuket): add personalized planning and mock booking checkout (#107)`). Changes below are uncommitted. |
| Remote | `origin` `https://github.com/helmyshehab/HelmAPP.git` |
| Public `main` | `1d0310762dd195e20c30a3440bfdb6a966b75a3b` (merge of PR #131). This worktree was 68 commits behind that commit when the branch was created. |
| Foundation V2 package | Not found on this checkout or on `origin/main`. There is no Foundation V2 migration, validator, data dictionary, sample record set, empty template, or migration guide. |

The standalone Foundation V2 brief and the international expansion brief were not in this checkout, Desktop, or Downloads. The readiness review at `C:\Users\DELL\Desktop\HelmAPP-prompt6\HELM-expansion-v2-readiness.md` and the seed's `quality_policy` were used. The older implementation contract is `C:\Users\DELL\Downloads\helm_cursor_expansion_prompt.md`. Where they differ, the V2 seed wins: publication stays off, the preferred rating text is **4.5/5 or 8.8/10** with meaningful recent reviews, and null does not mean zero or free.

No new catalog schema was added. A second foundation migration would conflict with a Foundation V2 package if it later shows up in another checkout.

## Source file

`data/research/helm_expansion_seed_v2.json` is a byte copy of the Downloads seed.

- Schema: `seed-2-research`
- SHA-256: `17042fb8dbc18f3e9c519b93da1e7657c680fe530e06d5f0b34ad6eeea2e49ae`
- `publication_allowed`: false
- 10 destinations, 626 places, 10 itinerary skeletons, 128 routes, 180 experience concepts, 16 collections, 40 neighborhoods, 4 villa targets, 1 quality policy
- The adapter reads this file and writes only under `data/research/out/`. The source file is not rewritten.

## Capability audit

Status values: **present** means the checkout contains the implementation; **origin-only** means it is on `origin/main` and absent here; **unverified** means this run did not execute that surface. Gaps are what V2 still needs.

| Requirement | Status | Where it lives | What it already supports | Gap |
|---|---|---|---|---|
| Catalog identity | Present. Unverified against a database in this run. | `supabase/migrations/20261118220000_step4_database_foundation.sql`, `20261118230000_step5_catalog_foundation.sql`, `20261202120000_catalog_integrity_provenance.sql`. External keys and `catalog.protected_fields`. | Stable place and destination identity, revisions, provenance, protected fields. | No reader for `seed-2-research`. Secondary categories (`sunset`, `dining`, `villa_candidate`, and the rest) are not `catalog.place_category` values. |
| Content-write helper | Present. Unverified in this run. | `services/helm-backend/src/modules/catalog/infrastructure/content-write.helper.ts` | Transaction-scoped writes, entity locks, protected-field lock order. | Research dry-run does not call it. Apply remains unauthorized. |
| Intake and enrichment | Present. Unverified in this run. | `20261204120000_catalog_spreadsheet_intake.sql`, `catalog-intake.service.ts`, `20261205120000_catalog_enrichment_jobs.sql`, `docs/CATALOG_INTAKE.md`, `docs/CATALOG_ENRICHMENT.md` | Spreadsheet dry-run/apply and field-level publication rights for catalog drafts. | Spreadsheet intake is a different contract. It does not accept the V2 research file. |
| Catalog JSON import | Present. Exercised by `test/catalog-import.test.ts`. | `domain/import-format.ts`, `docs/CATALOG_IMPORT.md`, `POST /v1/admin/catalog/import` | `helm.catalog.import.v1` only. Dry-run validates. Apply creates drafts and does not auto-publish. Null omission does not clear optional fields. | The V2 seed fails this schema. Name Arabic, slug contract, typed category, sources, and geo checks are missing. This batch does not send the seed to that endpoint. |
| Accommodation units | Present. Unverified in this run. | `supabase/migrations/20261203120000_pricing_offers_estimates.sql` `catalog.accommodation_units` | Unit slug, occupancy, active flag, parent place. | Seed has no exact unit name, bedroom, bathroom, view, inclusion, or exclusive-pool evidence. `private_pool_verified: false` means not verified. It is not proof that a pool is absent, and it does not create a unit. |
| Rate versions | Present. Unverified in this run. | Same pricing migration, `pricing.offer_rate_versions` | Component, party basis, occupancy, effective window, supplier-cost pair. | Every seed price amount is null. 98 rows carry `entire_unit_per_night` with no currency and no amount. Those are not quotes. |
| Manual price protection | Rule covered by the new adapter test. Database path unverified in this run. | Import update semantics in `docs/CATALOG_IMPORT.md`; protected fields in the provenance migration. | Existing import omits missing optional values instead of clearing them. | Adapter preview now refuses to clear a fixture approved price when the seed override is null. The approved Thailand transfer price was not loaded from a database here. |
| Hotel quotes, vacation rental mode | Origin-only. Unverified. | Local file `hotel-live-quotes.service.ts` has no `vacation_rental` mode. `origin/main` adds `mode: 'hotel' \| 'vacation_rental'` in that service. | Local service quotes hotels. Origin can request SerpApi vacation-rental mode. | Do not reimplement it on this older branch. Rebase onto `1d031076` before any quote work. No live SerpApi call in this run. |
| Curated itineraries | Origin-only. Unverified. | Not in this checkout. `origin/main` has `planner-curated-itinerary.service.ts`. This checkout has private trip itineraries in `20261121180000_trip_itinerary_foundation.sql`. | Private draft itineraries. | Ten V2 skeletons are candidate lists with `timing: resolve_locally`. They are not date-aware schedules. |
| Planner | Present for the Phuket path on this commit. Unverified in this run. | Planner module and `test/planner-*.test.ts` at `764ad4a`. Origin has later Thailand combo and live-search code. | Deterministic Phuket generation and preview tokens on this commit. | V2 routes, solar times, and multi-country templates are not connected. |
| Checkout and Trip Mode | Checkout present for Phuket on this commit. Trip Mode origin-only. Both unverified in this run. | `phuket-checkout.service.ts` and `test/phuket-checkout-flow.test.ts`. Breathtaking Trip Mode files are on `origin/main`, not in this worktree. | Phuket mock checkout at this commit. | Deposit, supplier confirmation, and Trip Mode boundaries were not exercised. No mock payment run in this batch. |

## Seed section against the runtime contract

| Seed section | Runtime contract | Adapter outcome |
|---|---|---|
| `destinations` | Import destinations need `externalKey`, English and Arabic names, and an existing geo country. | 10 research destination rows. Timezone is null. Bali is a region label, not a destination row. Geo ids were not checked in a database. |
| `places` | `helm.catalog.import.v1` place. One category from the place enum. Arabic name required. | Research candidates only. Dining is not coerced to restaurant, cafe, bar, or beach club. `villa_candidate` is not an exact unit. |
| `itineraries` | No curated itinerary import contract in this checkout. | 10 skeletons. All 85 candidate references resolve inside the seed. No meals, transfers, or solar times were invented. |
| `transfers` | No route import contract. | 128 directed route candidates. Reverse routes are not synthesized. Price is null, so none are quotes. |
| `experience_research_queue` | `catalog.experiences` is for catalog experiences, not unnamed concepts. | 180 concepts. `bookable: false`. Operator is null. |
| `villa_targets` | Units and offers. | 4 research targets. They are not inventory and are not copied onto place prices. |
| `collections` | No membership contract found. | 16 names with rules null and membership empty. |
| `neighborhood_research` | No score contract found. | 40 rows. Scores remain null and `scoreStatus` is `unscored`. |
| `quality_policy` | Not a catalog record. | Preserved as policy. Publication forced off. |

Identity matching, when an index is supplied, is ordered: HELM or approved external key, then verified supplier or official URL in the same destination, then same-destination normalized-name suggestions. Suggestions stay in review. The same normalized name in another destination does not become a link. This run did not load HELM rows, so the real seed has an empty index and no proposed identity links.

## Decisions recorded before any schema change

- The seed stays research. `publicationStatus` is `not_promoted`, `verificationStatus` is `not_verified`, and `approvalStatus` is `not_approved` on every emitted record.
- A catalog apply payload is not built for the seed. `validateCatalogImport` rejects it.
- `private_pool_verified: false` and `exact_unit_verified: false` are `explicitly_unverified`. `true` without sources is `claimed_without_evidence`, still not verified.
- Null price, null rating, null coordinates, and null hours stay null.
- A null `manual_price_override` does not clear an approved manual price on a matched HELM record.
- Promoted seed statuses (`published`, `verified`, `approved`) are downgraded. The file flag `publication_allowed_forced_false` is recorded if the file tries to allow publication.
- Required airports and directed corridors are coverage checks. Missing ones would be reported. They are not invented. On this file, BKK/DMK, HKT, KBV, DPS, IST/SAW, TZX, and NAV/ASR are present, as are Bangkok → Krabi flight, Krabi ↔ Phuket ferry or road, the sampled Bali road corridors, and Istanbul → Trabzon, Istanbul → Cappadocia, and Trabzon → Cappadocia flight leads.

## First batch

The first batch is preserved in `ccaba5f` on `codex/expansion-v2-research-main`. The original `feat/expansion-v2-research-adapter` worktree retains its earlier uncommitted files. The original preview reports listed below are generated outputs from that worktree.

| Path | Role |
|---|---|
| `services/helm-backend/src/modules/catalog/domain/expansion-research-seed.ts` | Parse, normalize, match, and preview. Format `helm.expansion.research.v2`. |
| `services/helm-backend/test/expansion-research-seed.test.ts` | Quarantine, null price, protected price, identity order, generic concepts, invalid references, full seed. |
| `services/helm-backend/scripts/expansion-research-dry-run.ts` | Read-only script. Writes the two output files. |
| `data/research/helm_expansion_seed_v2.json` | Immutable input. |
| `data/research/out/expansion-v2-research-records.json` | 1,015 normalized records. About 1.8 MB. |
| `data/research/out/expansion-v2-dry-run.preview.json` | Preview rows, gaps, airports, corridors. About 519 KB. |

Preview of the real file:

| Outcome | Count |
|---|---:|
| Records | 1,015 |
| Applicable to import | 0 |
| Proposed creates (blocked) | 619 |
| Proposed updates | 0 |
| Skips | 0 |
| Conflicts | 0 |
| Duplicates | 0 |
| Invalid | 0 |
| Quarantine | 2: `cappadocia--`, `uluwatu--` |
| Generic concepts | 5: `uluwatu--surf-lesson`, `canggu--surf-lesson`, `canggu--cooking-class`, `ubud--balinese-cooking-class`, `seminyak--cooking-class` |

The 619 proposed creates are named places with no HELM index loaded. They are not applicable. They still lack Arabic names, sources, ratings, coordinates, and a database geo check. `research_not_publishable` is a blocker on every research row.

Bali seed leads, not verified units:

| Destination | Accommodation rows | Villa leads | Unclassified accommodation | Verified exact units | Villa target |
|---|---:|---:|---:|---:|---:|
| Uluwatu | 25 | 21 | 4 | 0 | 25 |
| Canggu | 24 | 19 | 5 | 0 | 25 |
| Ubud | 37 | 32 | 5 | 0 | 30 |
| Seminyak | 37 | 31 | 6 | 0 | 30 |

Uluwatu is short 4 villa leads and Canggu is short 6. Ubud and Seminyak lead counts are above the villa target. None of those leads are exact-unit or private-pool verified. The 15/30/30/15/10 price mix was not assigned: every `target_price_band` is null.

Category coverage is incomplete on purpose. Across the 10 destinations, place rows do not yet cover hidden gems, sunrise, sports, or local specialties. Experience concepts do not cover hidden gems, sunrise, or sports. Partial place gaps include nature, day pass, photography, shopping, wellness, adventure, and cultural. Counts are in the preview's `categoryGaps` array (113 destination/category holes).

## Commands and results

```text
node --import tsx --test test/expansion-research-seed.test.ts
```

13 passed, 0 failed.

```text
node --import tsx --test test/catalog-import.test.ts
```

7 passed, 0 failed. Existing import behavior was not changed.

```text
npx tsc -p tsconfig.json --noEmit
```

Exit 0 in `services/helm-backend`.

```text
node --import tsx scripts/expansion-research-dry-run.ts
```

Exit 0. `ok: true`, `applicable: 0`, quarantine and corridor results as above.

Database integration tests were not run. `DATABASE_URL` was not set, and this batch does not apply.

## Unresolved

- Foundation V2 still has no located commit. Do not add a competing migration until that package is identified or explicitly ruled out.
- This branch does not contain the 68 commits on public `main`. Vacation-rental quotes, curated itineraries, and Trip Mode have to be taken from `1d031076` or later, not rebuilt here.
- Identity matching against real HELM rows, approved external keys, and the Thailand manual transfer price is unproven outside fixtures.
- Transactional, idempotent apply and rollback on a disposable database are not built. Apply stays unauthorized.
- No field research, source ledger, supplier match, or private-pool verification was done. Ratings, URLs, coordinates, hours, and prices are still unknown.
- Discover, Admin audit, planner questionnaires, checkout, and Trip Mode were not changed.
- The catalog, the import, and verification are not complete.

## Accommodation batch: exact-unit evidence and pricing

Built on `codex/expansion-v2-research-main` from `356d25c`. Only disposable local databases were used. No shared database was changed, no SerpApi call was made, and nothing was published. The seed stays in research status. The unrelated Android `GeneratedPluginRegistrant.java` change in this worktree was left unstaged.

### What already existed

| Area | Existing fields and write paths | Finding |
|---|---|---|
| Property | `catalog.places`, category `accommodation`. | Property identity is separate from units. Kept as is. |
| Unit | `catalog.accommodation_units`: `place_id`, `slug`, `unit_kind` (`room` or `whole_unit`), `max_adults`, `max_children`, `max_occupancy`, `is_active`. | No bedrooms, bathrooms, view, inclusions, pool access, or evidence link. **Gap.** |
| Offer | `pricing.offers`, scoped to `subject_kind = accommodation_unit`. `PricingRepository.assertOfferBelongsToUnit` guards the pairing. | Offers are already unit-scoped, so a property-level offer cannot price a unit. Kept as is. |
| Rate version | `pricing.offer_rate_versions`: `price_component` (base, cleaning_fee, mandatory_fee, transport), `party_basis`, `occupancy_code`, `price_unit`, `amount_kind`, `currency`, `tax_inclusion`, half-open `effective_from`/`effective_until`, `source_ref`, `source_url`, `verified_at`, `verification_status`. Amounts are immutable by trigger. A GiST exclusion prevents overlapping windows. `pricing.select_offer_rate` reads the highest `version_no`. | Currency, occupancy, basis, dates, tax flag, mandatory fees, and source were already covered. There was no rate origin. A manual price could not be told apart from an automated one, and nothing stopped an automated writer from closing or replacing a manual window. **Gap.** |
| Read path | `EstimateService` → `PricingRepository.selectOfferRate` → `pricing.select_offer_rate`. A per-night offer rate takes precedence over the monthly profile in `estimate-calculator`. | Reused unchanged as the normal pricing read path. |
| Manual price | Import null omission (`docs/CATALOG_IMPORT.md`), `catalog.protected_fields`. | Neither covers rate versions. **Gap.** |
| SerpApi | `hotel-live-quotes.service.ts` (`google_hotels`, `vacation_rentals=true` mode) returns property-level quotes keyed by `property_token` plus the after-tax total. They are stored as property-level candidate observations in `catalog.accommodation_price_observations`. | Property-level only. Not changed. These quotes cannot become unit rates. |
| Party comparison | Estimates price one offer per request. | No comparison of an entire villa against N rooms for the same party. **Gap.** |

### Schema change

`supabase/migrations/20261218120000_accommodation_unit_evidence_pricing.sql` is additive. It reapplied twice in a row on a fully migrated disposable database without errors.

- `catalog.accommodation_units` gains nullable `bedrooms`, `bathrooms`, `view_type`, `included_services`, where null means unknown. It also gains `pool_access`, which defaults to `unknown` and can be `none`, `shared_only`, or `private_exclusive`, plus `exact_unit_evidence_id` and `pool_evidence_id`.
- New append-only `catalog.accommodation_unit_evidence` table, with one row per claim:
  - Fields: `field_key`, `claimed_value`, `evidence_state` (`claimed`, `verified`, or `rejected`), `source_type`, `source_url` or `source_ref` (at least one required), `retrieved_on`, `verified_at`, `verified_by`, `notes`.
  - Verified evidence requires `retrieved_on`, `verified_at`, and a value.
  - Updates and deletes are blocked by trigger.
  - Staff can read it under RLS.
- Trigger `catalog.enforce_accommodation_unit_evidence`:
  - Any known `pool_access` requires `pool_evidence_id` pointing at verified `pool_access` evidence for the same unit with the same value.
  - `exact_unit_evidence_id` must point at verified `exact_unit_identity` evidence for the same unit.
  - Evidence from another unit is rejected.
- `pricing.unit_is_verified_private_pool_villa(unit_id)` is true only for an active `whole_unit` with `private_exclusive` pool access and both evidence links.
- `pricing.offer_rate_versions` gains `rate_origin`, which defaults to `legacy`. Other values are `automated_observation`, `research_import`, `estimate`, `manual_override`, and `supplier_confirmed`. It also gains `override_reason`, `approved_by`, and `approved_at`. Check constraints:
  - A manual override needs an amount, approval, a reason, and `manual_verified` or `rejected` status.
  - `supplier_confirmed` needs `supplier_provided`, `verified_at`, and a source.
  - `estimate` must use an estimate `amount_kind`.
- Trigger `pricing.protect_manual_override_rate`:
  - Origin and approval fields are immutable.
  - An approved manual override's window and status cannot change, and the row cannot be deleted, unless `pricing.manual_override_release` is set to `on` for that transaction. The admin batch below tightens this: deletion is always blocked and release goes through `pricing.release_manual_override`.
- `pricing.record_offer_rate(...)` is the guarded automated write path. Public execute is revoked.
  - It refuses the `manual_override` origin.
  - A null amount returns `skipped_null_amount`.
  - It locks the offer row.
  - An overlapping approved manual override returns `preserved_manual_override` with the manual row's ID.
  - An identical current row returns `unchanged`.
  - Otherwise it trims overlapping non-manual rows, keeps any tail after the new window as a new version, inserts the new version, and returns `inserted`.

### Code change

| Path | Change |
|---|---|
| `services/helm-backend/src/modules/pricing/domain/estimate-types.ts` | `RateOrigin`, `PoolAccess`. Optional `rateOrigin` on `OfferRateView`. `poolAccess` and `verifiedPrivatePoolVilla` on `AccommodationUnitView`. |
| `services/helm-backend/src/modules/pricing/infrastructure/pricing.repository.ts` | Unit reads include `pool_access` and the verified-villa function. Rate reads include `rate_origin`. |
| `services/helm-backend/src/modules/pricing/domain/stay-comparison.ts` | Pure party-aware pricing and ranking. See the rules below. |
| `services/helm-backend/src/modules/pricing/application/stay-comparison.service.ts` | `StayComparisonService.compare` loads each unit, offer, nightly base rate, cleaning fee, and mandatory fees through `PricingRepository`, then calls the domain comparison. |
| `services/helm-backend/src/modules/pricing/pricing.module.ts` | Registers and exports `StayComparisonService`. |

Comparison rules:

- **Units needed.** An entire unit counts once when the party fits; otherwise it is blocked. Rooms needed is the largest of ceil(adults ÷ max adults), ceil(guests ÷ max occupancy), and ceil(children ÷ max children). A room that does not accept children, or a party with too few adults to fill the rooms, is blocked.
- **Nightly base.** It must be `per_night` with `unit` party basis for every night. Fees scale by units booked, adults, children, or all guests, or count once for a group, and are multiplied by nights for `per_night`.
- **Money.** Totals use minor-unit integer arithmetic in the source currency. Mixed currencies inside one option, or across ranked options, block a total or ranking. Tax status is `included`, `not_included`, or `unknown`, and only `included` is comparable.
- **Price kind.** An option is `supplier_confirmed` only when every line is supplier-confirmed. Manual overrides, research imports, and estimates stay `estimate`. `reservable` also requires availability.
- **Private-pool villa filter.** A villa-only request blocks rooms and unverified whole units. A property-level rate or a standard-room rate therefore cannot qualify as a private-pool villa rate.

### Tests

New tests:

- `test/stay-comparison.test.ts`, six tests:
  - a group villa (1110.00) compared with two rooms (720.00)
  - the private-pool villa filter
  - unknown tax and mixed currency
  - group and unit fees counted once
  - manual and estimate prices are not supplier confirmation
  - an oversized party is ineligible
- `test/accommodation-unit-evidence-pricing.integration.test.ts` creates a `helm_qa_units_*` database, applies the plain PostgreSQL migrations, and drops the database afterwards. Without `DATABASE_URL` it reports a skip. It uses synthetic fixtures for one property with a standard room, a private-pool villa, shared-pool-only rooms, and a villa with no unit-level evidence. It covers:
  - Evidence rules: verified pool access without evidence, mismatched or cross-unit evidence, and undated verified evidence are rejected. Evidence rows cannot be updated or deleted.
  - Only the evidenced villa is a verified private-pool villa. The shared-pool room and the unevidenced villa are not.
  - **Manual price protection:**
    - The setup is an approved 350 USD manual override for 2027-07-01 to 2027-08-01.
    - A null research-import price returns `skipped_null_amount`.
    - A newer automated observation of 290 returns `preserved_manual_override`.
    - The rate history, IDs, approved values, and version numbers are unchanged.
    - Changing the window, changing the status, deleting the row, and inserting an overlapping row directly are all rejected.
    - A newer price observation and its derived profile are also stored without changing the rate history.
    - `PricingRepository.selectOfferRate` and `EstimateService` both return the manual 350 for every night.
  - Date-specific room rates: an open-ended 120, an identical repeat returning `unchanged`, and a 150 peak night on 2027-07-12 that keeps the tail as a new version.
  - A supplier-confirmed rate without `verified_at` is rejected.
  - The comparison through `StayComparisonService`, for a party of four adults over three nights:

    | Option | Total | Notes |
    |---|---:|---|
    | Evidenced pool villa | 1110.00 | Estimate, with three manual-override lines. Not reservable. |
    | Standard room | 780.00 | Two rooms needed. |
    | Shared-pool rooms | 600.00 | Supplier-confirmed and reservable. |
    | Unverified villa | 540.00 | |

    The cheapest-first ranking of all options puts the evidenced pool villa last. With the private-pool requirement, only that villa ranks.
  - The release setting allows a deliberate change within one transaction and does not leak to later transactions.

### Commands and results

The disposable database is a throwaway Docker container. It does not use the compose `helm_pg_data` volume.

```text
docker run -d --name helm-qa-expansion-pg -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55432:5432 postgres:15.14
```

From `services/helm-backend`, in PowerShell:

```text
$env:DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:55432/postgres"
$env:HELM_EXPANSION_TEST_SERVER_URL=$env:DATABASE_URL
node --import tsx --test test/expansion-research-seed.test.ts test/catalog-import.test.ts test/expansion-research-identity.integration.test.ts test/pricing-offers-estimates.integration.test.ts test/accommodation-unit-evidence-pricing.integration.test.ts test/stay-comparison.test.ts test/estimate-calculator.test.ts test/estimate-money.test.ts test/estimate-service-accommodation-cases.test.ts test/hotel-live-quotes.test.ts
```

53 tests: 53 passed, 0 failed, 0 skipped. The identity test output matched the earlier handoff: `{"indexedPlaces":5,"proposedIdentityLinks":1,"records":1015,"skip":1,"blockedProposedCreates":618,"applicable":0}`.

The migration changes tables that the planner and checkout read, so these suites were also run against the same database:

```text
node --import tsx --test test/planner-integration.test.ts test/planner-drafts.test.ts test/planner-http.test.ts test/phuket-live-checkout-walkthrough.test.ts test/phuket-live-select-walkthrough.test.ts test/phuket-checkout-flow.test.ts
```

51 tests: 51 passed, 0 failed, 0 skipped.

```text
node --import tsx scripts/expansion-research-dry-run.ts ../../data/research/helm_expansion_seed_v2.json <temp dir>
```

`ok: true`, 1,015 records, 0 applicable, 619 proposed creates without an identity index, 2 quarantined, 5 generic concepts, no missing airports or corridors. Output went to a temp directory, so tracked reports were not rewritten.

```text
npx tsc -p tsconfig.json --noEmit
```

Exit 0.

To check reapplication, all 72 plain PostgreSQL migrations were applied to a fresh `helm_qa_reapply_*` database, and then the new migration was applied twice more. Both reapplications succeeded, and the database was dropped afterwards.

### Remaining gaps

- No admin API or UI records unit evidence, approves manual overrides, or releases them. Writes are SQL-only for now. Any UI must follow the HELM design and interaction rules and get approval first. *(The admin API now exists; see the next section. The UI is still not built.)*
- `pricing.record_offer_rate` has no Nest caller yet. *(It now has a guarded internal boundary; see the next section.)* The only backend writer that inserts rate versions directly is `activity-seed.writer.ts`, and it writes experience offers, not accommodation units. Any direct writer is still blocked from changing an approved manual window by the trigger and the overlap exclusion constraint.
- Several planner and catalog read queries join `pricing.offer_rate_versions` directly instead of calling `pricing.select_offer_rate`, for example in `planner.repository.ts` and `catalog.repository.ts`. They order by `version_no`, so manual override rows still win there, but they do not read `rate_origin`.
- The planner, checkout, and Discover do not consume `StayComparisonService` yet. There is no HTTP endpoint for it.
- Tax amounts are not modelled. Only `tax_inclusion` is tracked, and an option that is not tax-inclusive is reported as not comparable rather than estimated.
- There is no extra-guest or extra-bed component beyond per-guest mandatory fees. Child age bands are not modelled.
- The comparison uses selling-price rate rows. It does not separate supplier cost from selling price or apply margin.
- SerpApi quotes remain property-level. There is no mapping from a `property_token` or vacation-rental listing to an exact unit, so live quotes cannot become unit rates.
- No real Bali unit, private pool, or rate is verified. The four villa targets and all accommodation leads are still research. Field and supplier verification has not been authorized or done.
- Shared database apply, live SerpApi calls, paid supplier verification, and publication each still need separate approval.

## Admin batch: unit evidence API, manual overrides, and rate ingest

Built on `f16b8d5`. This adds backend entry points only. There is no admin UI; any UI still needs design approval under the HELM UI rules.

### Schema change

Migration `supabase/migrations/20261218130000_accommodation_unit_admin_workflows.sql`:

- `pricing.offer_rate_versions` gains `released_at`, `released_by`, and `release_reason`. Check constraints require all three together, and require a released manual override to be `rejected`.
- `offer_rate_versions_no_overlap` now ignores `rejected` rows, so a released override keeps its dates and amount as history without blocking a replacement price.
- `pricing.protect_manual_override_rate` is redefined:
  - A manual override row can never be deleted.
  - Origin and approval fields stay immutable.
  - Release fields can be set once, and only while the release setting is on.
  - The window and status of a manual row are frozen unless the release setting is on and the row has not been released.
- `pricing.trim_offer_rate_window` and `pricing.next_offer_rate_version` hold the trimming and versioning logic shared by the writers. Trimming skips rejected rows, raises `exclusion_violation` when it meets a manual row, and keeps any tail after the window as a new version.
- `pricing.record_offer_rate` keeps its signature and outcomes and now uses those helpers.
- `pricing.approve_manual_override(...)` checks that the offer belongs to the unit, trims overlapping non-manual rows, inserts the `manual_verified` row with the actor, reason, and approval time, and returns the new row ID, version, and the superseded rows.
- `pricing.release_manual_override(...)` turns the release setting on and off inside the function, marks the row `rejected`, and records who released it, when, and why. It returns `no_data_found` for a wrong unit, offer, or non-manual row, and `unique_violation` for a second release.
- Public execute is revoked on all new functions.

### Code change

| Path | Change |
|---|---|
| `services/helm-backend/src/modules/catalog/domain/accommodation-unit-evidence.ts` | Zod schemas for recording evidence, with a typed claimed value per field, and for linking evidence. A source URL or reference is required, and verified evidence needs a retrieval date. |
| `services/helm-backend/src/modules/catalog/application/accommodation-unit-evidence.service.ts` | Reads evidence history, records evidence, and links verified evidence to the unit, writing an audit event for each write. |
| `services/helm-backend/src/modules/catalog/api/accommodation-unit-admin.controller.ts` | Admin routes under `admin/catalog/accommodation-units`. |
| `services/helm-backend/src/modules/catalog/catalog.module.ts` | Imports `PricingModule` and registers the controller and service. |
| `services/helm-backend/src/modules/pricing/domain/unit-rate-input.ts` | Zod schemas for unit-rate ingest, override approval, and release. |
| `services/helm-backend/src/modules/pricing/infrastructure/pricing-write-errors.ts` | Maps PostgreSQL write errors to 404, 409, or 400. |
| `services/helm-backend/src/modules/pricing/application/manual-price-override.service.ts` | Lists, approves, and releases unit-scoped manual overrides, with audit events. |
| `services/helm-backend/src/modules/pricing/application/unit-rate-ingest.service.ts` | `UnitRateIngestService.recordUnitRate`, the guarded internal boundary for automated unit rates. |
| `services/helm-backend/src/modules/pricing/pricing.module.ts` | Registers and exports both pricing services. |

Routes, all under `admin/catalog/accommodation-units/:unitId`:

| Method and path | Role | Audit action |
|---|---|---|
| `GET evidence` | operator or admin | none |
| `POST evidence` | operator for `claimed`; admin for `verified` or `rejected` | `catalog.accommodation_unit.evidence_record` |
| `PUT evidence-links` | admin | `catalog.accommodation_unit.evidence_link` |
| `GET manual-prices` | operator or admin | none |
| `POST offers/:offerId/manual-prices` | admin | `pricing.manual_override.approve` |
| `POST offers/:offerId/manual-prices/:rateVersionId/release` | admin | `pricing.manual_override.release` |

Rules enforced:

- Roles come from the database role source through the existing `RolesGuard`. Forbidden requests write no audit rows.
- Evidence is append-only. Verifying or rejecting sets `verified_by` to the actor and `verified_at` to today. Rejecting a claim that is currently linked unlinks it in the same transaction.
- A link must point at verified evidence of the right field for the same unit; evidence from another unit returns 400. `pool_access` is derived from the linked evidence value, not from the request.
- Approving and releasing an override record the actor, reason, time, amount, currency, and dates. The release setting is never exposed through the API.

Unit-rate ingest:

- `UnitRateIngestService` validates input, locks the offer, and requires the offer to be an `accommodation_unit` offer for the given unit before calling `pricing.record_offer_rate`. It rejects the `manual_override` origin and inputs without a source.
- It has no HTTP route and no caller yet. The scheduled or research import that should feed it has not been chosen.
- `activity-seed.writer.ts` was inspected and not rerouted. It writes experience offers, which `record_offer_rate` does not cover, and the trigger and exclusion constraint still protect manual windows from it.
- SerpApi stays property-level. The ingest requires an exact unit, so a property quote cannot enter as a unit rate.
- Planner and catalog queries that read `pricing.offer_rate_versions` directly either exclude `rejected` rows, require `manual_verified`, or only resolve an offer ID, so released overrides do not reappear as prices there.

### Tests

- `test/accommodation-unit-admin-http.integration.test.ts` creates a `helm_qa_unit_admin_*` database, applies the plain migrations and seed, and boots the real `AppModule` with mock authentication. It covers:
  - 401 without a token, 403 for a customer and for an operator writing verified evidence or links, and no audit rows from forbidden requests.
  - Validation errors, an unknown unit returning 404, evidence from another unit returning 400, and unverified evidence that cannot be linked.
  - A pool-only link does not make a verified private-pool villa; adding identity evidence does. Rejecting the identity evidence unlinks it, and relinking restores it. All four evidence rows remain in history.
  - Ingest inserts a valid rate and rejects a wrong offer, a missing unit, a missing source, and the `manual_override` origin.
  - An approved 350 override supersedes an automated 300 row and keeps its August tail. An overlapping approval returns 409 and a wrong offer returns 400. Later null and overlapping automated inputs return `skipped_null_amount` and `preserved_manual_override`, with rate history unchanged. `selectOfferRate` and `EstimateService` return 350.
  - An operator cannot release (403) and a wrong unit returns 404. An admin release keeps the dates and amount, and a second release returns 409. Afterwards the window is unpriced, and a new automated 295 is inserted and used by the estimate.
  - The audit actions listed above are written.
- `test/accommodation-unit-evidence-pricing.integration.test.ts` now releases through `pricing.release_manual_override`. The row stays with its dates and amount, deletion stays blocked, and the release setting is off inside and after the transaction.

### Commands and results

Logs and temporary files went to `D:\HelmTestData`. The disposable PostgreSQL container is `helm-qa-expansion-pg` (postgres 15.14 on `127.0.0.1:55432`), and its Docker data lives on D:.

The database was prepared the same way as the CI migration job: every plain PostgreSQL migration except the six storage-only files, then `seed.sql`, all applied twice. It was a fresh database named `helm_qa_ci_1797588763361`, and the check confirmed `geo.countries`, five published destinations, the `EG_OUTBOUND` market, and no storage schema. Each group then ran with the CI flags `--test-reporter=tap --test-concurrency=1 --test-force-exit --test-timeout=180000`, with `DATABASE_URL` pointing at that database and `HELM_EXPANSION_TEST_SERVER_URL` at the maintenance database.

| Group | Files | Tests | Pass | Fail | Skipped |
|---|---|---:|---:|---:|---:|
| Catalog enrichment HTTP | `catalog-enrichment-http.test.ts` | 5 | 5 | 0 | 0 |
| Catalog provenance HTTP | `catalog-provenance-http.test.ts` | 1 | 1 | 0 | 0 |
| Catalog D9 authorization | `catalog-d9-authz-integration.test.ts` | 1 | 1 | 0 | 0 |
| Unit admin | the two accommodation unit integration tests | 2 | 2 | 0 | 0 |
| Pricing | `estimate-money`, `estimate-calculator`, `pricing-offers-estimates.integration`, `estimate-service-accommodation-cases`, `stay-comparison` | 22 | 22 | 0 | 0 |
| Catalog import and research | `catalog-import`, `expansion-research-seed`, `expansion-research-identity.integration` | 21 | 21 | 0 | 0 |
| Planner and Phuket checkout | `planner-integration`, `hotel-live-quotes`, `planner-http`, `planner-drafts`, `phuket-checkout-flow`, `phuket-live-select-walkthrough`, `phuket-live-checkout-walkthrough` | 60 | 60 | 0 | 0 |

Total: 112 tests, 112 passed, 0 failed, 0 cancelled, 0 skipped. `npx tsc -p tsconfig.json --noEmit` exited 0.

Earlier catalog HTTP failures were caused by the environment, not this batch:

- The enrichment run had `DATABASE_URL` pointing at the unmigrated maintenance database, which gave `relation "geo.countries" does not exist`.
- D9 and provenance clone a `helm_pr1_fresh_*` template when one exists. Otherwise they call `apply-migrations.sh`, which needs `psql`, and `psql` is not installed on this machine. A template database built by the same CI-style setup let them run.

### Remaining gaps

- No admin UI. It needs design approval first.
- `UnitRateIngestService` has no caller. The `publish-*` and `ops-*-traveler-proof` scripts still insert a rate row directly when an offer has none; the trigger and exclusion constraint protect manual windows from them.
- The planner, checkout, and Discover do not use `StayComparisonService` yet.
- SerpApi quotes are still property-level, with no exact-unit mapping.
- Shared database apply, live SerpApi calls, paid supplier verification, and publication each still need separate approval.

## Planner batch: exact-unit stay comparison

Built on `1b4f2b2`. It adds a staff preview; the traveler planner, drafts, and checkout are unchanged.

- `POST /v1/admin/planner/stay-comparison` is open to operators and administrators. It returns 404 unless both `PLANNER_DETERMINISTIC_ENABLED` and the new `PLANNER_STAY_COMPARISON_ENABLED` (default `false`) are on. It is a staff route because the traveler planner's pricing interceptor hides stay component prices from travelers. Any traveler exposure needs a product and design decision.
- `PlannerStayComparisonService` uses the planner's own shortlist: `listEligibleStayCandidates` plus `filterStayCandidates`. Exclusions, unavailable offers, accessibility, and age rules still apply. A new `deferOccupancy` option leaves undersized rooms for the comparison to multiply, and the planner default is unchanged. The service then calls `StayComparisonService` for one party and one date range.
- `planStayComparison` picks one exact-unit offer per unit, preferring a confirmed-available offer. Units without a unit offer, priced only through monthly profiles, are listed under `excluded` as `no_exact_unit_offer`.
- Occupancy codes: a whole unit is priced at the party code, for example `4a`, which matches the planner's existing estimates. Rooms are priced at the fullest room's share of the party, for example `2a` for four adults in two-adult rooms, and every room uses that code. For whole units, `whole` and `any` rates are also considered; see the whole-unit rate lookup section below.
- The response reports `priceSource: exact_unit_offer_rates` and `propertyLevelQuotesIncluded: false`. The service has no dependency on the SerpApi hotel quote service. Each option keeps `priceKind` (`supplier_confirmed`, `estimate`, or `unknown`), `reservable`, and its blockers. `supplierConfirmationRequired` is false only when the cheapest ranked option is reservable.
- `unitsNeeded` in the pricing domain is now exported so the planner splits rooms with the same rule as the comparison.

Tests:

- `test/planner-stay-comparison-options.test.ts`, three tests: occupancy codes for villas, rooms, and family rooms; offer choice and profile-only exclusion; and the default filter still rejecting undersized rooms while `deferOccupancy` keeps them and exclusions still apply.
- `test/planner-stay-comparison-http.integration.test.ts` uses a disposable `helm_qa_stay_compare_*` database with synthetic Phuket units. It covers:
  - Access: 401 without a token, 403 for a customer, 400 for a check-out on or before check-in, and 404 when the flag is off.
  - Four adults over three nights:
    - The verified pool villa is 27000.00 THB, priced as an estimate and not reservable.
    - Two supplier-confirmed rooms are 15000.00 THB and reservable.
    - The unverified villa is 24000.00 THB.
    - A room missing the third night has no total.
    - A room with unknown tax is not comparable.
    - The ranking is rooms, then the unverified villa, then the verified villa.
    - Every priced line belongs to the unit's own offer.
  - With the private-pool villa requirement, only the evidenced villa ranks, and rooms and the unverified villa are ineligible.
  - A THB room and a USD villa each keep their own total, and the ranking is blocked with `mixed_currency_comparison`.
  - A party with a child gets no options and `no_eligible_stay`, because the synthetic places have no verified age facts. This is the planner's existing rule.

Results on a fresh CI-style database, `helm_qa_ci_1797589591670`: catalog enrichment HTTP 5 of 5, catalog provenance HTTP 1 of 1, catalog D9 authorization 1 of 1, unit admin 2 of 2, pricing 22 of 22, catalog import and research 21 of 21, planner stay comparison 4 of 4, and planner and Phuket checkout 60 of 60. That is 116 tests, 116 passed, 0 failed, 0 skipped. Backend type checking exited 0.

Current limitations:

- Operators and administrators can use the endpoint only when the flag is enabled. Customers get 403. The flag stays off by default.
- A party with children gets results only for stays with verified age facts, following the planner's existing rule. Otherwise the response is empty with `no_eligible_stay`.
- Traveler `generate`, draft stay replacement, checkout, and traveler price visibility are unchanged.

Open items:

- The planner `generate`, draft `replace-stay`, and checkout paths still price one unit and report `multiple_units_required` for parties that do not fit. Wiring the comparison into those paths would change traveler plans and checkout, so it needs separate approval.
- There is no admin UI for the preview. It needs design approval first.

### Whole-unit rate lookup

Committed in `8c9b2db`, this section was added afterwards. It changes the staff comparison only. `EstimateService`, the traveler planner, and checkout still look up a single occupancy code.

Occupancy codes in use:

- The seed migrations and the `publish-*` and `ops-*-traveler-proof` scripts write base nightly rates under party codes such as `2a` and `2a1c`, with `unit` party basis and `per_night`. The planner derives the same codes from the party.
- `any` is the column default for `pricing.offer_rate_versions.occupancy_code`. It is also the default in the unit-rate ingest and manual-override schemas, and seeds use it for party-independent rows such as per-stay cleaning fees.
- `whole` does not appear in seeds, scripts, or production code. It is used for whole-unit manual overrides in this expansion's tests (`accommodation-unit-evidence-pricing` and `accommodation-unit-admin-http`), and the admin API accepts it as free text.
- `pricing.select_offer_rate` matches the code exactly and returns the highest non-rejected version for that offer, component, party basis, code, and night. There is no fallback between codes in SQL.

Selected rule:

- `whole` and `any` are read as a whole-unit nightly price that does not depend on the party. They are considered only when all of these hold:
  - The unit is a `whole_unit`.
  - The party fits it, so one unit is needed.
  - The row is a `base` rate with `unit` party basis and `per_night`, on the same exact unit's offer and the same night.
- Rooms, and parties that exceed a whole unit's capacity, keep the single party-code lookup.
- Precedence for each night, in `chooseWholeUnitNightRate`:
  1. An approved manual override wins, whether it is stored under the party code, `whole`, or `any`. If manual overrides on several of these codes disagree, the night is unpriced with `ambiguous_rate:<night>`.
  2. Otherwise the party-specific rate, for example `4a`, wins over generic rates.
  3. Otherwise `whole`, then `any`. If both exist and disagree, the night is unpriced with `ambiguous_rate:<night>`.
- Rates disagree when their amount, amount kind, currency, tax inclusion, price unit, or rate origin differ. Released overrides are already excluded by `select_offer_rate`.
- A night with no applicable rate stays `missing_rate:<night>`. An option with any missing or ambiguous night has no total and is not comparable.
- Each cost line now reports the `occupancyCode` that priced it. The whole-unit price counts once, never per guest. Standard-room rates and SerpApi quotes are never used. The private-pool evidence gate, the age rule for children, and the estimate versus supplier-confirmed distinction are unchanged. A manual override is still reported as an estimate.

Tests added:

- `test/stay-comparison.test.ts`, two new tests:
  - The full precedence: a party rate over generic rates, `whole` over `any`, agreeing generic rates, disagreeing generic rates left ambiguous, a manual override under `whole` beating a party rate, conflicting manual overrides left ambiguous, a manual party rate winning, and per-stay or per-adult generic rows never applying.
  - An ambiguous night reports `ambiguous_rate` rather than `missing_rate`, and the option has no total.
- `test/planner-stay-comparison-http.integration.test.ts` adds a synthetic place for four adults over three nights:
  - A villa priced only under `whole` at 7000 is 21000.00 THB, one unit per night.
  - A villa priced under `any` at 6500 is 19500.00 THB.
  - A villa with a `4a` rate for two nights plus disagreeing `whole` and `any` rates is priced from `4a` for those nights. The third night is `ambiguous_rate:2027-09-03`, and the option has no total.
  - A villa with a supplier-confirmed `4a` rate of 9000 and an approved `whole` manual override of 8000, made through `pricing.approve_manual_override`, is 24000.00 THB. It shows three manual-override lines, is an estimate, and is not reservable.
  - A room with only an `any` rate is still looked up at `2a` and shows missing nights.
  - Requiring a private-pool villa ranks none of the unverified villas.
  - A stay past the rate window shows `missing_rate:2027-10-01`.
  - Eight adults make the villa ineligible, and it gets no lines and no total.

Results on a fresh CI-style database, `helm_qa_ci_1797590152116`: catalog enrichment HTTP 5 of 5, catalog provenance HTTP 1 of 1, catalog D9 authorization 1 of 1, unit admin 2 of 2, pricing 24 of 24, catalog import and research 21 of 21, planner stay comparison 4 of 4, and planner and Phuket checkout 60 of 60. That is 118 tests, 118 passed, 0 failed, 0 skipped. Backend type checking exited 0.

## Uluwatu research pilot (research only)

Status: research only. Local report files under data/research/uluwatu-pilot-2027-03/. No database writes, no publication, no UI or traveler changes, no SerpApi, no push. Report and ledger committed locally as a research-only record. data/research/helm_expansion_seed_v2.json unchanged (SHA-256 17042FB8DBC18F3E9C519B93DA1E7657C680FE530E06D5F0B34AD6EEEA2E49AE).

Batch 2 (2026-12-18): source ledger completed for all seven leads; March 12-15 2027 checks run for all five leads that needed one.

- Target stay: 2027-03-12 to 2027-03-15 (3 nights), 2 adults, 0 children. No comparable total and no all-in ranking: the USV RMS page shows the dates and party, but its rate breakdown says "Additional rates and fees may apply", so mandatory-fee completeness is unknown.
- USV RMS booking engine priced 31 units for the target dates (7 sold out). Meru $3,357.75, Nila $2,722.50, and Manis $2,268.75 (Villa Only, USD, incl. 21% tax and service) are recorded as exact-date public price observations, checked 2026-12-18T11:05:18Z with the public RMS URL. Control dates 10-13 May and 20-23 Mar show all units sold out, so availability is date-specific. Amendment, no-show, deposit, and balance terms for the rate plan remain pending.
- Hideaway, Mahi Mahi, Radisson, and PinkCoco: no three-night price for the target dates. Radisson TravelDeals gives 1-night refundable rows only (not a stay quote).
- Identity: read-only dry run found 0 Bali identities and 0 proposed links in the local CI DB. The shared catalog was not checked.
- Verdicts: Alila Villas Uluwatu, Karma Kandara, Radisson Blu (hotel alt.), PinkCoco (hotel alt.): pending. Hideaway Villas Bali Uluwatu, Uluwatu Surf Villas, Mahi Mahi Villa & Suites: keep for further review. No rejects.
- Corrections in batch 2: Karma pool conflict withdrawn (apartment reviews, not the pool villa); Alila tile complaint is shared-pool scope; Soulful $1,200 is a 1BR; PinkCoco Sanur address removed; USV Cliff Front 6 Karang pool is private to the house.
- Contract gaps (16 in the JSON). Blocking: stay dates and observation date on rate rows (effectiveFrom/effectiveUntil only); the `comparable` flag ignores date confidence; no cancellation or refund field; no optional-extra or refundable-deposit component; no rate-level inclusions; no stay-date availability or unit count; no aggregate type for monthly lowest or median prices; no price-scope field for property-level "from" prices; occupancy conflicts have no winning rule.
- Validation: proposed-normalized-records.json parses; 49 sources, 118 claims (80 supported, 12 conflict, 26 pending), each retained claim cites a source and each pending claim gives a reason; all lead and gap references resolve; the 31 USV totals match their 21% tax split; 0 unused sources; 67 report claim references, 0 unresolved; USV comparable_total null, mandatory_fee_completeness unknown, all_in_ranking empty; no local paths or capture artifacts in either file.
- Report: data/research/uluwatu-pilot-2027-03/research-report.md. Proposed normalized records: data/research/uluwatu-pilot-2027-03/proposed-normalized-records.json.

## Canggu research pilot (research only)

Status: research only. Report and ledger are under `data/research/canggu-pilot-2027-03/` and are committed locally as a research-only record. The batch made no database writes, no shared catalog access, no SerpApi calls, no publication, no UI, traveler, or code changes, and no push. `data/research/helm_expansion_seed_v2.json` is unchanged (SHA-256 17042FB8DBC18F3E9C519B93DA1E7657C680FE530E06D5F0B34AD6EEEA2E49AE). It follows the Uluwatu report and ledger structure.

- **Target stay:** the same as Uluwatu, 2027-03-12 to 2027-03-15, 2 adults, 0 children.
- **Leads:**
  - Villas: Ametis Villa, Theanna Villa and Spa Canggu, The Bali Dream Villa Resort Echo Beach Canggu, Villa Berawa, Villa M Bali Umalas.
  - Hotel alternatives: FRii Bali Echo Beach, Eastin Ashta Resort Canggu.
- **Browse-region decisions.** These are recorded in the ledger only and not applied to the catalog or the seed:
  - Pererenan is a distinct sub-area of the Canggu browse region; The Bali Dream is filed there.
  - Villa M keeps seed ID `canggu--villa-m-bali-umalas`, with researched location Umalas, Kerobokan. Its removal from the Canggu shortlist is proposed, not applied.
  - Villa Berawa has two identity candidates, kept separate and pending: the Joglo resort at Gg. Sri Kahyangan, and the Nova Oasis two-bedroom villa. Neither is linked to the seed ID.
- **Identity:** existing HELM matches are pending for all seven leads; the shared catalog was not checked.
- **Exact-date public price observations.** These were checked on 2026-12-18 in the direct engines, stopping before guest details:
  - Ametis Premiere Villa FLEXIBLE: IDR 22,398,282.
  - Theanna Aine Room Only: Rp 5,436,936.
  - The Bali Dream one-bedroom villa Room Only: IDR 3,996,000.
  - Eastin Deluxe King Kick Off 2027 Room Only: Rp 3,121,800.
  - Villa Berawa, Villa M, and FRii have no target-date price.
  - All nine displayed price observations are preserved with blank comparable totals and an empty all-in ranking.
- **Comparison blockers recorded per displayed price:**
  - members-only eligibility: Ametis, 3 prices;
  - unspecified adult/child split: Theanna 3, The Bali Dream 2;
  - contradictory taxes or fees: The Bali Dream, 2;
  - unverified booking window or package restrictions: Ametis Extended Stay, Eastin Kick Off 2027;
  - fee completeness unconfirmed at checkout, and rate terms not shown, where applicable.
- **New contract gaps G-17 to G-24.** These extend Uluwatu G-01 to G-16. Uluwatu gaps G-11, G-12, G-15, and G-16 were seen again.
- **Acceptance criteria for the next pricing-contract batch:**
  - AC-1 (G-17): record rate eligibility (public, members only, or unknown); anything other than public never ranks.
  - AC-2 (G-18): store a guest count with adults and children unknown, without assuming a split; it never satisfies the exact-stay check.
  - AC-3 (G-19): fee completeness gains a conflict state that keeps both statements and their sources, and it blocks comparison.
  - AC-4 (G-22): record minimum stay, booking or stay window, expiry, and bundled services; packages and unverified windows are not comparable with room-only rates.
- **Leads still needing research:** 7 of 7, with no rejects. Six remain on the Canggu shortlist, and Villa M is proposed for removal.
- **Validation:**
  - The ledger parses: 58 sources, 84 claims (57 supported, 13 conflict, 14 pending).
  - Every retained claim cites a source and every pending claim gives a reason.
  - All lead, candidate, decision, blocker, gap, and acceptance-criteria references resolve, and no source is unused.
  - The report has 71 claim references and 6 source references, all resolved.
  - Every comparable total is null and every all-in ranking is empty.
  - Neither file contains local paths or capture artifacts.
- **Files:**
  - Report: `data/research/canggu-pilot-2027-03/research-report.md`.
  - Proposed normalized records: `data/research/canggu-pilot-2027-03/proposed-normalized-records.json`.

## Exact-unit public rate observations (2026-12-18)

Ownership decision:

- `catalog.accommodation_price_observations` remains property-level candidate enrichment (keyed by `helm_id` + `property_token`, no `accommodation_unit_id`).
- `pricing.rate_observations` owns exact-unit public observations (linked to `catalog.accommodation_units`, staff-only RLS, isolated from supplier-confirmed `pricing.offer_rate_versions` and package checkout).

Schema, `supabase/migrations/20261218140000_exact_unit_public_rate_observations.sql` (additive, reapplies cleanly):

- `observation_scope` defaults to `legacy`, so existing rows keep `legacy` and their monthly-profile behavior. Other scopes: `exact_unit_stay`, `undated`, `monthly_median`, `property_level`.
- New columns: `rate_plan_name`, `check_in`, `check_out`, `adults`, `children`, `observed_at`, `resolved_source_url`, `displayed_subtotal`, `tax_and_service_amount`, `displayed_total`, `mandatory_fee_completeness` (`complete`, `incomplete`, `unknown`; default `unknown`), `availability_shown`, `optional_extras` (array), `refundable_deposits` (array), `terms` (object).
- `rate_observations_public_never_comparable`: every non-legacy row must be `is_comparable = false` with a reason. `pricing.derive_sampled_monthly_profile` reads only comparable rows, so public observations cannot reach monthly profiles. The function is unchanged.
- `rate_observations_exact_stay_complete`: an `exact_unit_stay` row needs stay dates, adults, children, `observed_at`, a source URL or reference, a displayed total, `price_unit = 'per_stay'`, and `amount = displayed_total`.
- Also checks the stay window, party, non-negative displayed amounts, and the JSON shapes.

Read path:

- `pricing/domain/public-rate-observation.ts`: the evaluator, plus parsers for stored terms, extras, and deposits. Missing or malformed terms become `pending`. Every item reports `priceKind: 'public_observation'`, `supplierConfirmed: false`, `bookableAvailability: false`, `packageTotalEligible: false`. An item ranks only with an exact unit and the exact stay, an exact party match, and `complete` fees. The RMS cancellation modal and the property's general terms stay separate fields, each with its own source.
- `pricing/application/public-rate-observation-preview.service.ts`: read-only query of non-legacy observations for one place. It does not read offer rates or monthly profiles.
- `POST /v1/admin/planner/stay-comparison/public-observations`: same roles (`operator`, `administrator`, `super-administrator`) and feature flags as the staff stay comparison.

Fixtures:

- RMS rows for Meru, Nila, and Manis use `mandatory_fee_completeness = 'unknown'`, because the Rate Breakdown says "Additional rates and fees may apply".
- Ranking is tested only with synthetic records marked `complete`.

Tests (disposable databases only):

- `test/public-rate-observations.test.ts`: 5 unit tests.
- `test/public-rate-observations-http.integration.test.ts`:
  - Database constraints reject a comparable public row and exact-stay rows missing dates, party, timestamp, source, displayed total, or the per-stay amount match.
  - Legacy rows default to `legacy` and still produce a monthly profile (2 samples, mean 600).
  - The staff route returns 401 without a token, 403 for a customer, 400 for bad dates, and 404 with the flag off.
  - All three RMS observations show their displayed subtotal, tax and service, total, source, observation time, and availability, with `mandatory_fees_unknown` and no ranking. Only the synthetic complete-fee record ranks.
  - A different party or different dates leave nothing rankable.
  - `derive_sampled_monthly_profile` finds no input for these units in the observed month or the stay month, and no profiles exist for them.
  - Stay comparison excludes them with `no_exact_unit_offer`.
  - Estimate isolation: for each of these units, `EstimateService.calculate()` returns without error an incomplete estimate. It reports `missing_month_rate` for `stay.night.2027-03-12`, `2027-03-13`, and `2027-03-14`, three `accommodation_night` lines with null totals, and null `groupSubtotalMinor` and `groupTotalMinor`. Any thrown error fails the test. The checkout prepare endpoint is not called in this test. Checkout already rejects incomplete estimates, and that is covered by the separate Phuket checkout regression below.
- Regression: `npm run typecheck` passed. Pricing, staff comparison, planner, and checkout suites passed (36 top-level tests, including the Phuket checkout HTTP suite with 10 subtests and the Phuket live checkout walkthrough). `supabase/tests/rls_pricing_offers.sql` passed as `helm_authenticated`.
- `data/research/helm_expansion_seed_v2.json` is unchanged, and the Uluwatu research records are unchanged.

## Public rate observation eligibility (Canggu acceptance criteria AC-1 to AC-4)

Built on `73d2a47`. This implements the four acceptance criteria from `data/research/canggu-pilot-2027-03/proposed-normalized-records.json` through the existing observation path: `pricing.rate_observations`, the evaluator in `public-rate-observation.ts`, and the staff preview. Only disposable databases were used. The staff flag `PLANNER_STAY_COMPARISON_ENABLED` still defaults to `false`. There are no traveler or UI changes and no SerpApi calls. The seed and both pilot ledgers are unchanged.

Schema: `supabase/migrations/20261218150000_public_rate_observation_eligibility.sql` is additive, adding columns with defaults and widening two checks. Existing rows default to `rate_access = 'unknown'` and `rate_restriction_status = 'unverified'`, so legacy rows and monthly profiles behave as before. `rate_observations_public_never_comparable` and `rate_observations_exact_stay_complete` are unchanged.

- **AC-1, rate access.**
  - `rate_access` is one of `public`, `members_only`, or `unknown`.
  - Any value other than `unknown` needs `rate_access_statement` and `rate_access_source_url`.
  - Only `public` with both evidence fields can rank. Otherwise the preview reports `rate_access_members_only` or `rate_access_unknown`, and still shows the displayed amounts and the source.
- **AC-2, party evidence.**
  - New scope `unit_stay_guest_count` holds an exact unit and dates with `displayed_guest_count`. It requires `adults` and `children` to be null, so "Guests 2" cannot be stored as 2 adults and 0 children.
  - An `exact_unit_stay` row without adults and children is still rejected.
  - When adults and children are stored, a displayed guest count must equal their sum.
  - The preview reports `party_breakdown_unknown`, plus `mismatched_party` when the count differs from the request.
- **AC-3, fee conflicts.**
  - `mandatory_fee_completeness` gains `conflict`.
  - `fee_statements` is an array of `{statement, sourceUrl}`, and a conflict needs at least two statements.
  - The preview returns both statements and reports `mandatory_fees_conflict`.
- **AC-4, rate restrictions.**
  - New columns:
    - `rate_restriction_status`: `verified`, `unverified`, or `conflict`. Anything other than `unverified` needs a statement and a source.
    - `min_stay_nights`.
    - Half-open `booking_window_*` and `travel_window_*`.
    - `offer_expires_at`.
    - `bundled_services` (strings).
    - `is_package`.
  - A row ranks only when its restrictions are `verified` and the requested stay satisfies them.
  - Exclusions: `rate_restrictions_unverified`, `rate_restrictions_conflict`, `package_not_room_only`, `minimum_stay_not_met`, `travel_window_not_met`, `booking_window_timezone_unverified`, `booking_window_not_met`, `offer_expired`.
  - Breakfast as a bundled service does not exclude a non-package rate.
- **Booking-window timezone.**
  - Date-only booking windows are evaluated in the timezone established by the rate source, stored as an IANA name in `booking_window_timezone`. The preview's `evaluatedAt` instant is converted to a local date in that zone, then compared with the half-open window.
  - Example: a Bali window ending `2026-12-11` still ranks at `2026-12-10T15:59:59Z` and is excluded from `2026-12-10T16:00:00Z`, which is local midnight in `Asia/Makassar` (UTC+8).
  - A booking window without a verified timezone stays visible and reports `booking_window_timezone_unverified` instead of ranking. A null, blank, or unknown timezone counts as unverified.
  - The database accepts only null or a name PostgreSQL recognises (`pricing.is_known_timezone`, constraint `rate_observations_booking_window_timezone_valid`).
  - `offer_expires_at` remains a `timestamptz` and is compared as an instant, independent of the booking-window timezone.
- **Blank evidence.**
  - Evidence must contain a non-whitespace character. Empty or whitespace-only access statements, restriction statements, and source URLs are rejected by `rate_observations_evidence_text_not_blank`. The rules `rate_observations_rate_access_evidence` and `rate_observations_restriction_evidence` now require non-blank text, not just non-null values.
  - `rate_observations_fee_statements_shape` rejects fee statements whose `statement` or `sourceUrl` is blank.
  - The evaluator applies the same rule. A `public` access record or `verified` restriction record with blank evidence reports `rate_access_unknown` or `rate_restrictions_unverified`, and `parseStoredFeeStatements` drops blank fee statements.

Code:

- `pricing/domain/public-rate-observation.ts` adds:
  - the types `RateAccessEvidence`, `FeeStatement`, and `RateRestrictions`;
  - the parsers `parseStoredFeeStatements` and `parseStoredBundledServices`, which drop malformed values;
  - the four exclusion families above;
  - an `evaluatedAt` argument, which defaults to now;
  - new preview fields: `adults`, `children`, `displayedGuestCount`, `rateAccess`, `feeStatements`, `rateRestrictions`, and `evaluatedAt`.
- If an observation lacks access or restriction data, it is treated as `unknown` access and `unverified` restrictions, never as eligible.
- `pricing/application/public-rate-observation-preview.service.ts` reads the new columns. The route, roles, and feature flag are unchanged.

Fixtures and tests:

- `test/public-rate-observation-eligibility.test.ts`, 7 unit tests. The Canggu fixtures come from the pilot ledger; synthetic records are labelled as such.

  | Fixture | Exclusions |
  | --- | --- |
  | Ametis Premiere FLEXIBLE, IDR 22,398,282 | members only, fees unknown, restrictions unverified |
  | Ametis Extended Stay, IDR 18,878,553 | members only, fees unknown, restrictions unverified (minimum 3 nights; breakfast) |
  | Theanna Aine, Rp 5,436,936 | party breakdown unknown, fees unknown, restrictions unverified |
  | The Bali Dream 1BR, IDR 3,996,000 | party breakdown unknown, fee conflict (both statements and sources kept), restrictions unverified |
  | Eastin Kick Off 2027, Rp 3,121,800 | fees unknown, restriction conflict (current-month wording) |

  - A 2-night query adds `minimum_stay_not_met` to Extended Stay.
  - 25 single-change variants of a synthetic eligible public room-only stay each produce exactly the expected exclusions. These include a missing, blank, or unknown booking-window timezone, and blank access or restriction statements and sources.
  - Three satisfied variants rank cheapest first: verified windows (in `Asia/Makassar`) and expiry, breakfast included, and the base.
  - Bali midnight boundary: a window ending `2026-12-11` ranks at 15:59:59Z and is excluded at 16:00:00Z and 16:30:00Z on 10 December. A window opening on `2026-12-11` is open at 16:00:00Z.
  - Expiry compares instants: an offer expiring at `2026-12-10T16:00:00Z` is live one second earlier and expired at that instant, whatever the booking-window timezone.
- `test/public-rate-observations.test.ts`: the synthetic complete-fee fixture now carries public-access and verified-restriction evidence. RMS rows now also report `rate_access_unknown` and `rate_restrictions_unverified`, because the Uluwatu ledger recorded neither.
- `test/public-rate-observations-http.integration.test.ts` uses a disposable database.
  - It checks the new constraint rejections, and that new columns on a legacy-style row take their defaults. For empty, spaces-only, and tab-and-newline strings, the database rejects blank access and restriction statements and sources, blank fee statements and fee sources, and a blank timezone. It also rejects the unknown timezone `Bali/Canggu`.
  - The Canggu fixtures are stored through SQL and read through the staff route with their exclusions, displayed totals, and sources. Only the synthetic eligible row ranks.
  - Twelve stored single-blocker rows each report exactly the expected exclusions through the HTTP preview. The booking-window row is stored with `Asia/Makassar`, and an added row with no timezone reports `booking_window_timezone_unverified`.
  - A stored Bali booking window read through the preview service at fixed instants ranks at 15:59:59Z and is excluded at 16:00:00Z and 16:30:00Z, and its timezone round-trips.
  - The Canggu units produce no monthly profile, have no offer rate versions, are excluded from stay comparison with `no_exact_unit_offer`, and get incomplete IDR estimates.
  - The legacy monthly-profile assertion is unchanged.

Isolation: the preview is still the only reader of these columns. No checkout, package, offer-rate, or monthly-profile code reads `pricing.rate_observations` public scopes. Every preview item keeps `supplierConfirmed: false`, `bookableAvailability: false`, and `packageTotalEligible: false`.

Results after the timezone and blank-evidence fixes, on a fresh CI-style database (`helm_qa_ci_1797596688844`, all plain migrations and the seed applied twice): catalog enrichment HTTP 5 of 5, catalog provenance HTTP 1 of 1, catalog D9 authorization 1 of 1, unit admin 2 of 2, pricing 24 of 24, catalog import and research 21 of 21, public observations 13 of 13, planner stay comparison 4 of 4, and planner and Phuket checkout 60 of 60. That is 131 tests, 131 passed, 0 failed, 0 skipped. `supabase/tests/rls_pricing_offers.sql` passed as `helm_authenticated` in a rolled-back transaction, with the `psql` meta line stripped. Backend type checking exited 0.

Remaining:

- Booking windows are checked against the preview time in the source's timezone, not against a planned booking date.
- No Canggu or Uluwatu ledger entry records a booking-window timezone, so any real date-only booking window stays excluded until its source timezone is verified.
- No writer or admin route records these fields yet; fixtures are inserted by SQL in tests.
- Re-running `20261218140000` on its own after this migration would narrow the scope and fee checks again. Applying the full migration sequence, as CI does, restores them.

## Foundation batch: verified supplier mappings and exact-unit quotes (2026-12-22)

Built on `main` at `ae2c9ec` (PR #139). Disposable databases and mock payments only. `PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED` stays off by default and Bali stays unpublished. No supplier, SerpApi, or payment provider was called.

Existing contracts kept as they are:

- `catalog.places` and `catalog.accommodation_units` stay the property and unit records.
- Append-only `catalog.accommodation_unit_evidence` still proves exact identity.
- Unit-scoped `pricing.offers` stay the rate plans, and `pricing.offer_rate_versions` keeps manual-override protection.
- `pricing.rate_observations` stays public and staff-preview only.
- `catalog.intake_identity_mappings` keeps the property-level SerpApi tokens used by intake matching. It is not reused for units or plans, so intake matching is unaffected.
- `planner.provider_quote_evidence` stays the short-lived quote cache.
- Immutable `pricing.estimate_snapshots` stays the checkout audit record that bookings reference.

What changed:

- **`pricing.supplier_inventory_mappings`** (migration `20261222120000`, additive). It maps a supplier's property, room or villa, and rate plan IDs to existing places, units, and offers.
  - IDs are namespaced: property IDs per supplier, unit IDs per supplier property, plan IDs per supplier unit. Each HELM record has one external ID per supplier.
  - Each row records its source type, URL or reference, retrieval date, and verification status.
  - A trigger enforces the parent chain, unit ownership, and offer ownership. A verified child needs a verified parent, and a verified unit needs verified `exact_unit_identity` evidence.
  - Identity and provenance cannot be edited, and rows cannot be deleted. Status only moves from claimed to verified, or to rejected.
  - Rejecting a property or unit mapping also rejects the mappings under it, so they stop binding and their rooms and plans can be mapped again under a corrected parent.
  - `pricing.record_supplier_mapping` is idempotent. It returns `inserted`, `unchanged`, or `verified`, and raises `unique_violation` on a conflict.
  - `SupplierMappingImportService` rolls back the whole batch on any conflicting or invalid row, and supports dry runs.
- **Exact-unit binding.** This now goes only through verified property, unit, and plan mappings, an active supplier, an active unit with verified identity evidence, and an active, available offer. A supplier unit ID that appears only inside quote evidence binds nothing.
- **Quote contract `helm.exact-unit-quote.v2`.** Each quote names:
  - the supplier, the quote reference, and the property, unit, and plan IDs;
  - the stay dates, adults, children, and child ages;
  - the original currency and the final payable total;
  - mandatory-fee completeness;
  - board, cancellation, and payment terms;
  - `observedAt` and `expiresAt`.

  The cache key covers the inventory, stay, and party, but not the currency. The source is either `supplier_rates`, valid to the earlier of its expiry and the 10-minute live window, or `written_quote`, valid to its own expiry for that stay only. A quote is used only if its fees are complete and its currency is convertible; otherwise the stay falls back to property level. A not-valid check constraint on the cache rejects new or refreshed room quotes that are not v2, not fee-complete, or missing refs. Old rows are left as they are.
- **`ExactUnitQuoteRecorderService`.** It stores a quote under its stay key until the quote's expiry. It rejects:
  - invalid quotes;
  - incomplete or unknown fees;
  - quotes observed in the future;
  - expired quotes;
  - unmapped inventory;
  - mock supplier quotes when payments are not mocked.

  It writes no offers, rate versions, or observations.
- **Checkout audit.** The snapshot's exact-unit entry keeps the full quote, its SHA-256 digest, the three mapping IDs, and the expiry. A paid quote stays on record after the cache row is refreshed or deleted. The validator returns:
  - `UNIT_CHANGED` for a rejected or replaced mapping or changed terms;
  - `SUPERSEDED` for a different price;
  - `EXPIRED` for a missing cache row or a quote past its expiry;
  - `MISSING` for a digest or key mismatch.

Tests:

- `test/supplier-inventory-mappings.integration.test.ts` (new) runs on a disposable database. It covers:
  - the upgrade over existing places, units, evidence, a manual override, a public observation, and a v1 cache row, with IDs and rows unchanged;
  - dry runs and the claimed-then-verified import, where a repeat is unchanged;
  - namespacing across properties and suppliers;
  - conflicts in both directions at each level, wrong-unit and wrong-plan records, unverified evidence, and a verified child under a claimed parent, each rolling back its whole batch;
  - immutability and no-delete;
  - every recorder rejection;
  - a written quote writing no rates and not covering other dates, parties, or plans;
  - the cache constraint;
  - a rejected mapping followed by its correction, and a rejected property whose rooms and plans are rejected with it and then remapped;
  - a full reapply of all migrations and the seed, with the manual rate preserved.
- `test/thailand-exact-unit-stay.integration.test.ts` now imports mappings and records quotes through the services. It adds:
  - snapshot quote, digest, and mapping assertions;
  - an audit subtest where the paid quote survives a cache refresh and deletion and the snapshot stays immutable;
  - a rejected rate-plan mapping, which needs a refresh even after re-import;
  - rejected property and room mappings and a deactivated supplier, each blocking unpaid checkout;
  - a supplier expiry that passes while the cache row is still fresh;
  - public exact-stay observations and a written quote for an unmapped room, which leave the stay property-level;
  - a paid-offer retry that returns the original booking after the price moves and the property mapping is revoked.

  Property-level Phuket checkout and the traveler-response leak checks still pass. The leak check now covers the save, draft, checkout booking, and trip booking responses, and also matches supplier refs, quote refs, quote sources, cache keys, mapping IDs, and digests.
- `test/thailand-live-combo.test.ts` adds unit cases for written-quote expiry, unknown and incomplete fees, expiry before checkout, an expired written quote, an unconvertible currency, another party, and the old v1 contract.
- CI has a new must-not-skip step for the mapping test, and the walkthrough gate is now 11 subtests and 12 tests.

| Area | Status |
| --- | --- |
| Property, unit, and rate plan mappings with provenance, idempotent import, and conflict rejection | Implemented |
| Exact-unit binding from verified mappings only | Implemented |
| Quote contract v2, recorder, snapshot audit trail, and checkout validation | Implemented, tested with the mock supplier |
| Real supplier mapping files (property, room, and plan IDs per supplier) | Needs a supplier feed or extranet export |
| Real supplier quotes for `supplier_rates`, and written pilot quotes for `written_quote` | Needs a supplier feed or written replies |
| FX beyond USD and THB for supplier currencies such as IDR | Pending. Quotes in those currencies fall back to property level |
| Admin route or scheduled job for mapping import and quote recording | Staff routes added in the staff intake batch below. No scheduled job |
| Supplier record management (contracts, credentials, active state) beyond `pricing.suppliers` | Verified accommodation agreements and an authority lookup added in the agreements batch below. Credentials and contract documents stay outside the database. Not yet consulted by binding or checkout |
| Availability, allotment, and booking confirmation with the supplier after payment | Supplier booking records with the mock supplier added in the supplier booking batch below. No live supplier adapter, allotments, or holds |
| Cancellation and refund execution against the quoted terms | Supplier cancellation records with the mock supplier added in the supplier booking batch below. A traveler refund ledger with mock payments was added in the refund batch; refunds are requested by an administrator, never automatically. Penalties are recorded as the supplier reports them, not computed from the terms |
| Exact-unit flag on, and Bali or other new destinations published | Not started. Needs separate approval |

## Staff intake batch: mapping import and quote recording (2026-12-22)

Built on `main` at `528941e` (PR #141). This is a backend API only, with no UI. Disposable databases and mock payments only. The exact-unit flag stays off and Bali stays unpublished. No supplier, SerpApi, or payment provider was called.

Routes under `POST /admin/supplier-intake`. Each has a role check on the route and again in `SupplierIntakeService` (database roles only). Apply and reject also recheck an unrevoked `identity.user_roles` grant inside the write transaction and hold it until commit.

| Route | Role | What it does |
| --- | --- | --- |
| `mappings/preview` | Operator or above | Dry-runs the existing importer. Returns each row's outcome, the HELM place, unit, and offer names it targets, whether the whole batch is applicable, and a preview digest. Writes nothing. |
| `mappings/apply` | Administrator or above | Applies all-or-nothing through `SupplierMappingImportService`, under the supplier's import lock. Inside the transaction the outcomes are compared with the preview; any difference rolls the batch back with 409. A conflicting or invalid batch returns 409 and writes nothing. |
| `mappings/:mappingId/reject` | Administrator or above | Rejects a mapping with a required reason. The existing trigger rejects its child mappings. Takes the same supplier lock as imports first. Already rejected returns 409, and an unknown ID returns 404. |
| `quotes/preview` | Operator or above | Evaluates a v2 quote with the recorder's checks. Returns the bound place, unit, and offer, the stay, party, currency, total, fee completeness, terms, and the time it stays payable until, plus a preview digest. Writes nothing. |
| `quotes/apply` | Operator or above | Inside the transaction, rebinds the quote with share locks on its mappings, supplier, unit, evidence, and offer, rechecks expiry after the locks, and compares the result with the preview. Then it stores the quote as stay-specific evidence until its expiry. Refused quotes return 400, a changed binding or outcome returns 409, and neither writes anything. |

Preview digests cover the payload and what applying it would do now: each mapping row's outcome and existing mapping ID, or the quote's digest, cache outcome, cache key, offer, and mapping IDs. So the following return 409 and write nothing:

- an edited payload;
- a mapping rejected, verified, or remapped after the preview;
- a replayed apply.

Without this, a mapping rejected after preview would be silently recreated by apply. Quote recording stays at operator or above, matching the unit-evidence policy: operators submit evidence, and administrators link evidence, set manual rates, and apply or reject mappings.

Each apply or reject that changes something writes one `ops.audit_events` row in the same transaction. An apply that changes nothing returns its unchanged outcomes and writes no row:

- `pricing.supplier_mappings.apply` records the supplier, preview digest, outcome counts, and each row.
- `pricing.supplier_mapping.reject` records the reason and every mapping rejected with it.
- `planner.exact_unit_quote.record` records the outcome, cache key, quote digest, source, supplier refs, bound IDs, stay, party, total, and validity.

The recorder still writes no offers, rate versions, or observations, so a written supplier reply stays evidence for its own stay and party only. Existing place, unit, evidence, and offer IDs and approved manual rates are unchanged.

Tests: `test/supplier-intake-admin-http.integration.test.ts` boots the API with mock auth and payments on its own disposable database. It seeds a hotel with two verified units, offers, a manual override rate, a public observation, and a test supplier. It covers:

- role checks: 401 without a token, 403 for a traveler, 403 for an operator on mapping apply and reject, and 403 inside the transaction for a role the database does not grant;
- previews that write nothing;
- edited payloads and replays, which return 409 without duplicate mappings, cache rows, or audit rows;
- a conflicting batch that applies nothing;
- a mapping rejected after preview, both sequentially and while the apply waits on the supplier lock, which blocks the whole batch;
- a quote whose rate-plan mapping is rejected or remapped after preview, or that expires between preview and apply, which is refused. That includes a rejection committed while the apply waits on its share lock;
- the payable-until time for live and written quotes;
- written quotes that do not cover other dates or parties;
- unmapped, fee-incomplete, expired, and v1 quotes, which are refused;
- a property reject that rejects five mappings and stops quotes binding;
- catalog, evidence, rate, and observation snapshots, which match before and after.

CI runs it as a must-not-skip step with 11 tests.

### CI note: catalog-enrichment parallel-start failure

Main CI run 51141606040 (first attempt) failed `catalog-enrichment-integration` test 6, "parallel starts reuse job". This was reproduced locally on a dedicated disposable Postgres 15.14 instance: one failure in three runs, with the same error. It is a real race, not infrastructure. When two starts race, the losing insert into `catalog.enrichment_jobs` hits the fingerprint unique index. `CatalogEnrichmentRepository.insertJob` is meant to reuse the existing job in that case, but it matches `duplicate key` against `err.message`. Drizzle wraps the Postgres error, so the message is "Failed query: …" and the job is not reused. Proposed fix, not yet made: detect `23505` with `postgresErrorFields(err)` instead of the message.

## Next database decision: supplier booking contract (2026-12-22, proposal only)

Recorded on `main` at `cf1f4ac` (PR #142). This is a decision record only: no migration, code, flag, or publication change. The exact-unit flag stays off and Bali stays unpublished.

### What existing records can already represent

| Area | Existing records | What they cannot say |
| --- | --- | --- |
| Supplier authority | `pricing.suppliers` (code, names, `is_active`). `pricing.supplier_inventory_mappings` gives verified property, unit, and rate-plan IDs with provenance, a one-way status chain, cascading rejection, no delete, and audited staff intake. `offer_rate_versions.rate_origin = 'supplier_confirmed'`. | Any contract or permission to sell. There's no merchant of record, net or commission model, booking channel, contract reference, or validity window. `is_active` is the only authority signal. |
| Availability | `pricing.offers.availability_status` (`unknown`, `available`, `unavailable`, undated). The `planner.provider_quote_evidence` cache holds v2 quotes for one stay and party until expiry. The immutable `pricing.estimate_snapshots` freezes the paid quote and its digest. `bookings.checkout_offers.expires_at` is HELM's own price hold. `pricing.rate_observations` is public research only. | Dated availability, allotments, or a supplier hold. Supplier availability isn't recorded separately from price. The quote cache is overwritten on refresh, so only the frozen snapshot is durable. |
| Booking confirmation | `bookings.demo_trip_bookings` (idempotent on `quote_id`, frozen quote, payment status). `bookings.demo_booking_services`: status `pending`, `confirmed`, or `needs_attention`, plus `confirmed_at` and `confirmed_by`. A confirmed stay needs a free-text `reservationReference` inside `details`. | A supplier booking reference, a supplier ID, or a link to the rate-plan mapping and frozen quote on the service. There's no supplier-side state machine and no idempotency key for supplier calls. Staff can move a service from confirmed back to pending, which clears `confirmed_at` with no history, and service updates write no audit row. |
| Cancellation | `terms.cancellation` in the v2 quote, as free text. Rate-observation terms (research). `balance_due_date`. | Structured penalties or deadlines, a booking or service cancellation status, a cancellation flow, a supplier cancellation reference, or a penalty amount. |
| Refunds | `bookings.payment_intents`: purpose `deposit`, `balance`, or `full`; `amount_minor > 0`; status `created`, `failed`, or `succeeded`; unique `(booking_id, client_request_key)`. The payment port has `createSession` and `confirmSession` only, mock only. | Any refund record, refunded amount, refund status, or provider refund ID, and no refund method on the payment port. There's no split between the supplier penalty and the traveler refund, and no FX treatment between the EGP charge and the supplier's currency. |

Two existing risks matter before any real supplier booking:

- Bookings, services, and payment intents cascade-delete with the user account.
- `ops.audit_events` rows can be changed or deleted by the backend's elevated role.

### Proposed smallest contract

All of this is additive. It reuses the mapping-chain trigger pattern, the frozen quote and digest, the payment idempotency keys, and audited staff writes.

1. **`pricing.supplier_agreements`** (append-only, one-way `claimed` to `verified` or `rejected`). Columns:
   - `supplier_id`, `scope` (`accommodation`);
   - `merchant_of_record` (`helm` or `supplier`), `pricing_model` (`net` or `commission`) with its rate, `booking_channel` (`api`, `extranet`, or `email`);
   - `contract_ref`, plus `effective_from` and `effective_until` with no overlaps;
   - verification fields.

   Exact-unit binding would also require a verified agreement covering the booking date. Credentials stay out of Postgres.
2. **`bookings.supplier_bookings`**, one row per stay service. Columns:
   - links: `service_id` (unique), `supplier_id`, `rate_plan_mapping_id`;
   - the frozen quote: payload, `quote_sha256`, `supplier_quote_ref`, supplier currency and total;
   - `cancellation_policy`, a JSON list of `{until, penalty_minor}` entries, plus `free_cancellation_until`;
   - supplier call fields: `request_idempotency_key` (unique per supplier), `supplier_booking_ref` (unique per supplier once confirmed), `supplier_cancellation_ref`, `penalty_minor`;
   - `status`: `requested` to `confirmed` or `failed`, then `confirmed` to `cancel_requested` to `cancelled` or `cancel_failed`.

   A trigger enforces those transitions, freezes identity and quote fields, and forbids deletes. Each transition writes an `ops.audit_events` row in the same transaction. A stay service could then be marked confirmed only with a confirmed supplier booking, replacing the free-text reference.
3. **`bookings.payment_refunds`** (append-only). Columns:
   - `payment_intent_id`, `supplier_booking_id`;
   - `amount_minor > 0`, currency, reason;
   - `client_request_key`, unique per booking;
   - `provider_refund_id`;
   - status `created`, `succeeded`, or `failed`.

   This keeps `payment_intents` as charges only. It also needs a `refund` method on the payment port and the mock adapter.
4. **Booking columns.** On `demo_trip_bookings`:
   - add `amount_refunded_minor`, between 0 and the amount paid;
   - widen `payment_status` with `partially_refunded` and `refunded`;
   - add a `booking_status` of `active` or `cancelled`, with `cancelled_at`.

   Change the user-account cascade to `restrict` for bookings that have a non-mock supplier booking or payment.

Excluded until a supplier requires them: dated allotments and holds (the frozen quote plus the supplier's confirmation response is the availability record), FX conversion beyond the existing USD and THB, and a separate supplier call log (`ops.audit_events` is enough unless it must be tamper-evident).

Suggested order: agreements first, since nothing else needs them to exist. Then supplier bookings with mock confirmation and cancellation, then refunds through the mock payment adapter. Each is a separate PR with disposable-database tests, and none flips the exact-unit flag.

## Agreements batch: verified supplier agreements and authority lookup (2026-12-22)

Built on `main` at `99964dc` (PR #143). This is a backend API only, with no UI. Disposable databases and mock payments only. The exact-unit flag stays off and Bali stays unpublished. No supplier, SerpApi, or payment provider was called. Supplier booking, cancellation, refunds, and live activation are later PRs.

### Schema change

Migration `20261222150000_supplier_agreements.sql` adds `pricing.supplier_agreements`, one row per agreement version, linked to an existing `pricing.suppliers` row:

- scope (`accommodation` only), `contract_ref`, and provenance: source type, source reference, and the date it was retrieved;
- `merchant_of_record` (`helm` or `supplier`), `pricing_model` (`net`, or `commission` with a percentage above 0 and at most 100), free-text pricing terms, and `booking_channel` (`api`, `extranet`, or `email`);
- `effective_from` and an optional `effective_until`, both inclusive, with the end on or after the start;
- `verification_status` and the verified, rejected, and revoked actor, time, and reason fields;
- `supersedes_agreement_id` for a new version of an earlier agreement.

Credentials and contract documents stay outside the database: references are single-line, bounded text, and the API refuses references or terms that look like URL credentials, passwords, secrets, tokens, or API keys.

A trigger keeps the records auditable:

- New rows start as `claimed`.
- `claimed` can move to `verified` or `rejected`, and `verified` can move to `revoked`. Nothing else is allowed, so a rejected or revoked agreement cannot return.
- Terms and provenance are immutable; a change is a new row that supersedes the old one.
- When a superseding version starts later than the verified one, the old version stays verified and records `ended_on`, the day before the new one starts, so authority has no gap. Only a version that supersedes it and starts the next day can set `ended_on`, and it can only move earlier. A version starting on or before the old one revokes it instead.
- Verifying requires an active supplier and a retrieval date.
- Rows cannot be deleted.

The proposal had only `rejected`. Revocation is a separate status so that a verified agreement keeps its verification record when it ends. An exclusion constraint refuses two verified agreements for the same supplier and scope whose date ranges overlap. Because it is enforced by Postgres, a second concurrent approval waits for the first and then fails. RLS is forced, staff can read, and the traveler and anonymous roles cannot write.

`pricing.supplier_authority_on(supplier_id, scope, date)` returns the verified agreement covering that date for an active supplier, or nothing.

### API

Routes under `/admin/supplier-agreements`. Each has a role check on the route and again in `SupplierAgreementService` (database roles only). Every write also rechecks an unrevoked `identity.user_roles` grant inside its transaction and writes one `ops.audit_events` row in the same transaction.

| Route | Role | What it does |
| --- | --- | --- |
| `POST /` | Operator or above | Records a claimed agreement for a supplier code. Unknown suppliers return 404 and invalid terms return 400. |
| `POST /:agreementId/verify` | Administrator or above | Verifies a claimed agreement, with an optional retrieval date. If it supersedes a verified agreement, the same transaction ends that agreement the day before the new one starts, or revokes it if the new one starts on or before it. Either way it writes an audit row naming the new agreement. An overlap, an inactive supplier, or a wrong status returns 409. |
| `POST /:agreementId/reject` | Administrator or above | Rejects a claimed agreement with a required reason. |
| `POST /:agreementId/revoke` | Administrator or above | Revokes a verified agreement with a required reason. |
| `GET /?supplier=code` | Operator or above | Lists every version for a supplier, including rejected and revoked ones. |
| `GET /authority?supplier=code&date=YYYY-MM-DD` | Operator or above | Answers whether the supplier has verified accommodation authority on that booking date. It returns the agreement, merchant of record, pricing model, commission, booking channel, and dates, or `authorized: false` with `unknown_supplier`, `inactive_supplier`, or `no_verified_agreement`. Claimed, rejected, revoked, and expired agreements give no authority. |

The authority lookup is a read path only. Exact-unit binding, property-level checkout, and the mock flows do not consult it yet; that wiring belongs with supplier bookings.

### Tests

`test/supplier-agreements-http.integration.test.ts` uses its own disposable databases and boots the API with mock auth and payments. It covers:

- a fresh install, applied twice with the seed;
- an upgrade over existing suppliers, a hotel, a unit with verified evidence, an offer, an approved manual override rate, and a verified mapping chain. The agreement migration changes no existing row, and after every migration and the seed are reapplied, IDs and content match apart from seed `updated_at` bumps;
- role checks: 401 without a token, 403 for a traveler, 403 for an operator on verify, reject, and revoke, 403 inside the transaction for a role the database does not grant, and permission denied for the traveler database role;
- invalid claims: commission mismatches, reversed dates, impossible dates, other scopes, unknown fields, and credential-like references or terms. None writes a row;
- date boundaries: the day before the start and the day after the end have no authority, the start and end dates do, and an open-ended agreement covers later dates. An agreement starting the day after another ends does not overlap it;
- an overlapping approval that returns 409, and a concurrent approval that waits for an uncommitted one on the same dates and is then refused. Two simultaneous approvals give one 200 and one 409;
- revocation, which removes authority and leaves the claim, verify, and revoke audit rows with actors and reason;
- a superseding version that revokes the old one in the same approval, and a version that names another supplier's agreement, which is refused;
- a future-dated version: the current agreement keeps authority before and on the day before the new start date, and the new version has it from its start date on. Two later versions approved at once give one 200 and one 409 with no overlapping coverage. Ending coverage directly in the database is refused, and revoking the current agreement still removes its authority at once;
- inactive suppliers: verification refused, no authority, and authority restored when the supplier is reactivated;
- database-level refusal of term edits, illegal transitions, deletes, inserts that skip the claim, and reversed dates;
- catalog, evidence, offer, rate, and mapping snapshots, and the approved manual rate, which match before and after.

CI runs it as a must-not-skip step with 13 tests.

If a superseding version is revoked before it starts, the version it ended keeps its shortened coverage, and staff must record a new version to cover the gap.

## Supplier booking batch: booking and cancellation records with a mock supplier (2026-12-22)

Built on `main` at `70ee438` (PR #144). This is a backend API only, with no UI. Disposable databases, mock payments, and an in-memory mock supplier only. The exact-unit flag stays off and Bali stays unpublished. No supplier, SerpApi, or payment provider was called. Refunds are a later PR.

### Schema change

Migration `20261222170000_supplier_bookings.sql` adds `bookings.supplier_bookings`, one row per attempt to book one paid stay service with its supplier. Each row binds:

- the booking and its stay service;
- the booking's estimate snapshot, plus a copy of the frozen exact-unit quote, its digest, supplier quote reference, stay dates, supplier currency and total, and cancellation terms;
- the verified rate-plan mapping the quote came through, and its supplier;
- the verified agreement covering the check-in date.

On insert, a trigger refuses the row unless:

- the service is an unconfirmed stay of a paid booking, and the snapshot is the booking's own;
- the rate-plan mapping chain is verified for the same supplier;
- verified agreements cover every night.

The status chain is enforced by the trigger:

- `requested` moves to `confirmed` (with the supplier booking reference) or `failed` (with a reason).
- `confirmed` moves to `cancel_requested` (with a cancellation idempotency key and reason).
- `cancel_requested` moves to `cancelled` (with the supplier cancellation reference and penalty) or `cancel_failed`. `cancel_failed` moves back to `cancel_requested` to retry.

Each outcome is written only by its own transition and then kept. Identity and quote fields never change, and rows cannot be deleted.

Unique indexes allow one live (not failed) row per stay service, one row per request idempotency key and per cancellation key, and one row per supplier booking reference. A failed attempt can be followed by a new attempt. Foreign keys use `restrict`, so a supplier booking cannot disappear through a booking or user cascade. RLS is forced, staff can read, and the traveler and anonymous roles have no access.

A second trigger, on `bookings.demo_booking_services`, refuses to confirm a stay that has a live supplier booking unless that booking is `confirmed`, and requires the stay's `reservationReference` to be the supplier booking reference. Stays without a supplier booking, including property-level checkout, the mock flows, and stays whose only attempts failed, confirm as before. The existing staff route returns 409 for these refusals.

### Supplier port

`SupplierBookingPort` has `book` and `cancel`, each with an idempotency key, and an optional `lookupBooking` that reads an earlier request's outcome by its key without booking. A thrown error means the outcome is unknown. The only adapter is `MockSupplierBookingAdapter`, which handles the `mock` supplier only and keeps bookings in memory. A repeated key returns the first outcome. Tests can script declines, outages, and lost responses. A request is refused unless the booking has mock payments, `PAYMENT_PROVIDER` is `mock`, and the quote's supplier is `mock`.

### API

Routes under `/admin/supplier-bookings`. Each has a role check on the route and again in `SupplierBookingsService` (database roles only). Every state change rechecks an unrevoked `identity.user_roles` grant inside its transaction and writes one `ops.audit_events` row in the same transaction. A retry that changes nothing writes none.

| Route | Role | What it does |
| --- | --- | --- |
| `POST /` with `serviceId` and `quoteSha256` | Operator or above | Records the request after checking every binding above, then calls the supplier with the stored key outside the transaction and records the confirmation or failure. If the stay already has a live supplier booking for the same quote, that booking is returned, and resubmitted if it is still open. A different quote returns 409. If the supplier does not answer, the response is 503 and the request stays open. |
| `POST /:id/submit` | Operator or above | Retries an open request with the same key. Before calling, it rechecks that verified agreements still cover every night. If not, it sends no booking. Instead it looks up the earlier request by its key: a booking the supplier holds is recorded as confirmed, so staff can cancel it, and one it never received is recorded as failed. If the supplier cannot say, or offers no lookup, the request stays open for staff review with a 409. |
| `POST /:id/cancel` with `reason` | Administrator or above | Cancels a confirmed booking with a stored cancellation key, or retries an open or refused cancellation with the same key. A cancelled booking is returned unchanged. Only when the supplier confirms the cancellation does the stay move to `needs_attention`, with the traveler-visible note "This stay was cancelled with the hotel. HELM will contact you about next steps." The note promises no refund or amount. |
| `GET /?bookingId=` | Operator or above | Lists every attempt for a booking. Idempotency keys and the quote payload are not returned. |

Exact-unit checkout itself is unchanged. It still runs only behind `PLANNER_THAILAND_EXACT_UNIT_STAYS_ENABLED`, which stays off.

### Tests

`test/supplier-bookings-http.integration.test.ts` uses its own disposable databases and boots the API with mock auth, mock payments, and the mock supplier. It covers:

- a fresh install, applied twice with the seed;
- an upgrade over existing paid bookings, services, snapshots, catalog, mappings, and an approved manual rate. The supplier booking migration changes no existing row. After every migration and the seed are reapplied, the existing rows match. The only additions are the empty services from rerunning the legacy `20261128150000` backfill;
- role checks: 401 without a token, 403 for a traveler, 403 for an operator on cancel, 403 inside the transaction for a role the database does not grant, and permission denied for the traveler database role;
- the agreement requirement: an uncovered stay, a stay running past the agreement's end date, and a claimed-only agreement are refused without calling the supplier;
- binding refusals that write nothing: an unknown digest, an activity service, an unpaid booking, a real-payment booking, a different property, and an already confirmed stay;
- a supplier outage that leaves the request open and the stay unconfirmable, then a retry that confirms it. Confirming the stay with another reference is refused, and confirming it with the supplier reference is accepted;
- three concurrent requests for one stay, which create one supplier booking. A lost supplier response followed by a retry reaches the same supplier booking with the same key. A settled booking is not sent again;
- a declined request recorded as failed, followed by a second attempt;
- cancellations: a repeated cancel that does not call the supplier again, an outage retried with the same key, a refused cancellation retried, and three concurrent cancels that give one cancellation. The stay reopens and cannot be reconfirmed. No refund row is written, the refunded total stays 0, and the payment provider gets no refund call;
- an agreement revoked while requests are open:
  - a booking the supplier accepted before its answer was lost is reconciled as confirmed by its key;
  - a request the supplier never received is recorded as failed;
  - one whose lookup fails stays open with no audit row.

  No booking is sent after revocation, and new requests and new attempts are refused. A lost cancellation answer for the reconciled booking is then settled by retrying with the same key;
- the traveler's view: no cancellation note while a cancellation is pending or refused, and "cancelled with the hotel" only after the supplier confirms. The note mentions no refund, amount, or currency;
- delete restrictions: a booking, stay service, or user with a supplier booking cannot be deleted, while a booking without one still deletes with its services;
- database-level refusal of quote edits, illegal transitions, outcome rewrites, deletes, and inserts without a covering agreement;
- catalog, mapping, and rate snapshots, and the approved manual rate, which match before and after.

CI runs it as a must-not-skip step with 14 tests.

## Refund batch: traveler refund ledger with mock payments (2026-12-22)

Built on `main` at `4038239` (PR #145). This is a backend API only, with no UI. Disposable databases and the in-memory mock payment provider only. The exact-unit flag stays off and Bali stays unpublished. No payment provider, supplier, or SerpApi was called.

### Schema change

Migration `20261222190000_payment_refunds.sql`:

- `bookings.demo_trip_bookings.amount_refunded_minor`, default 0. A check keeps it between 0 and `amount_paid_minor`. A trigger lets it change only from a succeeded refund.
- `bookings.payment_refunds`, one row per refund. Columns:
  - booking and the charge it returns (`bookings.payment_intents`), both `on delete restrict`;
  - `amount_minor > 0`, currency, `client_request_key` unique per booking, provider, `mock`, reason, `requested_by` (`on delete restrict`), `requested_at`;
  - status `requested`, `succeeded`, or `failed`;
  - outcome fields `provider_refund_ref` and `succeeded_at`, or `failed_at` and `failure_reason`, each required by its status.

  The insert trigger locks the booking. It refuses a refund that would take requested and succeeded refunds past either the booking's amount paid or the refund's charge. It also refuses a refund that:
  - names a charge that hasn't succeeded or belongs to another booking;
  - uses a currency other than both the booking's and the charge's;
  - starts with an outcome.

  Status moves only from `requested` to `succeeded` or `failed`, request fields never change, and refunds cannot be deleted. A charge with refunds keeps its booking, status, amount, and currency. RLS is forced with a staff read policy, and every grant is revoked from `public`, `helm_anon`, and `helm_authenticated`.

The proposal above suggested two more things, which this batch leaves out:
- widening `payment_status` with refund states. Checkout and balance payments read that column, so it stays unchanged and the refunded total is its own column;
- linking refunds to a supplier booking.

Balance payment closes once a booking has a pending or succeeded refund. The traveler payment view (`GET /v1/planner/checkout/bookings/:id`) adds `amountRefundedMinor` and `refundPendingMinor` and reports `canPayBalance: false`. `pay-balance` returns 409, unless it replays a balance paid earlier under the same key. Before this change, once every service was confirmed, a traveler whose deposit was refunded could pay the full old balance and be marked `paid_in_full`. The traveler UI does not show refunds yet; that needs a design review.

Supplier penalties stay on `bookings.supplier_bookings`. They are what HELM owes the supplier, not what the traveler gets back.

### Payment port

`PaymentPort` gains an optional `refund({idempotencyKey, bookingId, providerSessionId, amountMinor, currency})`, where `providerSessionId` is the refunded charge's session. It returns `succeeded` with a provider reference or `failed` with a reason. A thrown error means the outcome is unknown. `MockPaymentAdapter` keeps refunds in memory by key, and a repeated key returns the first answer. Test seams script `accept`, `decline`, `unreachable`, and `lost_response`, where the mock refunds but the answer is lost.

### API

`admin/refunds`. Each change rechecks the actor's role inside the transaction and commits with one `ops.audit_events` row: `bookings.refund.request` with the reason, `bookings.refund.succeed`, or `bookings.refund.fail`.

| Route | Who | Behavior |
| --- | --- | --- |
| `GET ?bookingId=` | Operator or above | Amount paid, refunded, and pending; each succeeded charge with its refunded and pending amounts; and each refund. |
| `POST /` with `bookingId`, `paymentIntentId`, `amountMinor`, `reason`, `clientRequestKey` | Administrator or above | Records the refund against a succeeded mock charge of the booking under the client's key, then asks the provider with a stored key derived from the refund. The same key with the same charge, amount, and reason returns the same refund without sending a settled one again. The same key with anything different gets a 409, and so does an amount beyond what is still refundable from the charge or the booking. Allowed only on mock-payment bookings with the mock provider. |
| `POST /:id/retry` | Administrator or above | Retries an open refund with the same provider key. A settled refund is returned unchanged. |

If the provider does not answer, the API returns 503. The refund stays `requested`, still counts against the amount paid, and is retried with the same key. Nothing starts a refund automatically. Cancelling a supplier booking writes no refund; an administrator decides the amount.

### Tests

`test/payment-refunds-http.integration.test.ts` uses its own disposable databases and boots the API with mock auth and mock payments. It covers:

- a fresh install, applied twice with the seed;
- an upgrade over existing paid bookings, which changes no booking or service, and a reapply;
- roles: 401 without a token, 403 for a traveler or an operator requesting or retrying, 200 for an operator reading, and 403 inside the transaction for an ungranted role. Invalid amounts and keys get 400;
- partial refunds of the deposit adding up to it, then a refusal for 1 more. A booking paid in full is refunded charge by charge; 1 more than the deposit from the deposit is refused. Payment status is unchanged;
- charge binding: failed, created, other-booking, and unknown charges are refused through the API and in the database. So are a charge in another currency, refunds past the charge, and changing a refunded charge's status or amount;
- duplicates: a repeated key returns the same refund with one provider call; a changed amount under the same key is refused; four concurrent requests with one key give one refund;
- concurrency:
  - three concurrent 250,000 refunds against 600,000 paid: two succeed and one is refused;
  - the same race on the deposit of a booking paid 2,000,000 also stops at the charge;
  - two raw concurrent database inserts are refused past the amount paid without the service's lock;
- unknown answers: a lost answer leaves the refund open and reserved, and a retry with the same key settles it with the provider's original refund. An unreachable provider is retried and succeeds. A declined refund releases its amount;
- duplicate answers: four concurrent retries of a lost refund settle it once. The refunded total and the audit history count it once;
- failed writes:
  - an injected audit failure on the success record rolls the outcome back, leaving the refund open, reserved, and unaudited until a retry settles it;
  - an administrator whose role is revoked after the provider call gets 403, and nothing is recorded until a current administrator retries;
  - a refused insert writes nothing and makes no provider call;
- the outdated balance: after a partial or full deposit refund, or while a refund is pending, the traveler payment view shows `canPayBalance: false` and `pay-balance` returns 409 with no new charge. A booking without refunds still pays its balance, and a balance paid before a refund replays under its original key;
- refusal on a real-payment booking, with no row and no provider call;
- database refusal of request edits (including the charge), outcome rewrites, deletes, direct changes to the refunded total, lowering the amount paid below it, and inserts that start with an outcome;
- delete restrictions: a booking or user with refunds cannot be deleted, while a booking without refunds still deletes with its services;
- a reapply after refunds exist, which keeps refunds and totals unchanged.

The supplier booking test also checks that cancellations write no refund and make no refund call. CI runs the refund test as a must-not-skip step with 16 tests.
