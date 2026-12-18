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

## Next batch, after this preview is accepted

Use the committed branch based on `main` and run the disposable identity integration test at the start of the accommodation batch. Next, extend the existing accommodation-unit contract for exclusive-pool evidence and date-specific exact-unit prices, and verify the relevant manual-price protection paths on disposable fixtures. A property-level lead still requires evidence before it can become a verified exact unit or rate. Shared database apply, live SerpApi and publication require separate authorization.
