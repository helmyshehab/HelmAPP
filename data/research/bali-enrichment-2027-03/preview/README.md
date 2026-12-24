# Bali pilot import preview with enrichment (draft only), March 2027

Read-only research checkpoint. Apply not authorized; Bali stays unpublished; exact-room stays stay off. Generated from `3784d3b` with `services/helm-backend/scripts/bali-pilot-import-preview.ts` on a disposable Postgres database.

## Counts

28 leads: 1 link to an existing property, 24 proposed draft create pending identity clearance, 3 blocked. 0 applicable.

| Destination | Link | Proposed draft create | Blocked |
|---|---|---|---|
| uluwatu | 1 | 5 | 1 |
| canggu | 0 | 5 | 2 |
| ubud | 0 | 7 | 0 |
| seminyak | 0 | 7 | 0 |

Unpublished records: Unpublished-record match: pending until an authorized read-only export is available. Absence from the published catalog is not proof the property is new.

Price-related ledger claims are staff research evidence only. They are not offers, rate versions or traveler totals, and are not carried into import fields.

## Enrichment against the baseline checkpoint

Enrichment file: `data/research/bali-enrichment-2027-03/enrichment.json` (checked 2026-12-24, SHA-256 `b6acbf553a2a961b1f436527891adf3ba062ee96fb503125a52237e0aa92569f` over LF-normalized content). The saved file is the only input for reruns; nothing is fetched again, and `--check` fails if the file changes. Field changes from the baseline: 5 closed, 28 filled but pending review (editorial Arabic names or official-only locations), 3 still open with new evidence recorded. Outcome changes: 0.

| Lead | Field | Baseline | Now | Result |
|---|---|---|---|---|
| uluwatu--karma-kandara | nameAr | missing | editorial draft | closed pending review |
| uluwatu--hideaway-villas-bali-uluwatu | nameAr | missing | editorial draft | closed pending review |
| uluwatu--uluwatu-surf-villas | addressText | missing | verified (official only) | closed pending review |
| uluwatu--uluwatu-surf-villas | coordinates | missing | verified (official only) | closed pending review |
| uluwatu--mahi-mahi-villa-suites | nameAr | missing | editorial draft | closed pending review |
| uluwatu--mahi-mahi-villa-suites | coordinates | missing | verified (corroborated) | closed |
| uluwatu--radisson-blu-bali-uluwatu | nameAr | missing | editorial draft | closed pending review |
| uluwatu--pinkcoco-uluwatu | nameAr | missing | editorial draft | closed pending review |
| canggu--ametis-villa | nameAr | missing | editorial draft | closed pending review |
| canggu--theanna-villa-and-spa-canggu | nameAr | missing | editorial draft | closed pending review |
| canggu--the-bali-dream-villa-resort-echo-beach-canggu | nameAr | missing | editorial draft | closed pending review |
| canggu--the-bali-dream-villa-resort-echo-beach-canggu | coordinates | missing | verified (corroborated) | closed |
| canggu--frii-bali-echo-beach | nameAr | missing | editorial draft | closed pending review |
| canggu--eastin-ashta-resort-canggu | nameAr | missing | editorial draft | closed pending review |
| canggu--eastin-ashta-resort-canggu | coordinates | missing | conflicted | still open |
| ubud--hanging-gardens-of-bali | nameAr | missing | editorial draft | closed pending review |
| ubud--hanging-gardens-of-bali | coordinates | missing | inconclusive | still open |
| ubud--komaneka-at-tanggayuda | nameAr | missing | editorial draft | closed pending review |
| ubud--the-samaya-ubud | nameAr | missing | editorial draft | closed pending review |
| ubud--adiwana-dara-ayu-villas | nameAr | missing | editorial draft | closed pending review |
| ubud--ubud-padi-villas | nameAr | missing | editorial draft | closed pending review |
| ubud--ubud-padi-villas | coordinates | missing | verified (corroborated) | closed |
| ubud--alaya-resort-ubud | nameAr | missing | editorial draft | closed pending review |
| ubud--adiwana-bisma | nameAr | missing | editorial draft | closed pending review |
| ubud--adiwana-bisma | coordinates | missing | verified (official only) | closed pending review |
| seminyak--the-samaya-seminyak | nameAr | missing | editorial draft | closed pending review |
| seminyak--disini-luxury-spa-villas | nameAr | missing | editorial draft | closed pending review |
| seminyak--disini-luxury-spa-villas | coordinates | missing | verified (corroborated) | closed |
| seminyak--the-wolas-villas | nameAr | missing | editorial draft | closed pending review |
| seminyak--the-wolas-villas | coordinates | missing | verified (official only) | closed pending review |
| seminyak--impiana-private-villas-seminyak | nameAr | missing | editorial draft | closed pending review |
| seminyak--impiana-private-villas-seminyak | coordinates | missing | conflicted | still open |
| seminyak--pradha-villas-seminyak | nameAr | missing | editorial draft | closed pending review |
| seminyak--pradha-villas-seminyak | coordinates | missing | verified (corroborated) | closed |
| seminyak--alila-seminyak | nameAr | missing | editorial draft | closed pending review |
| seminyak--ize-seminyak | nameAr | missing | editorial draft | closed pending review |

Contract check of the 24 draft rows against helm.catalog.import.v1: 24 valid, 0 invalid. Rows are checked in memory only and never submitted.

| Lead | Arabic display name (editorial draft) | Pronunciation review |
|---|---|---|
| Karma Kandara | كارما كاندارا | no |
| Hideaway Villas Bali Uluwatu | هايدواي فيلاز بالي أولواتو | yes |
| Mahi Mahi Villa Suites | ماهي ماهي فيلا سويتس | no |
| Radisson Blu Bali Uluwatu | راديسون بلو بالي أولواتو | no |
| PinkCoco Uluwatu | بينك كوكو أولواتو | no |
| Ametis Villa | أميتيس فيلا | no |
| Theanna Villa and Spa | ثيانا فيلا آند سبا | yes |
| The Bali Dream Villa Resort Echo Beach Canggu | ذا بالي دريم فيلا ريزورت إيكو بيتش تشانغو | no |
| FRii Bali Echo Beach | فري بالي إيكو بيتش | yes |
| Eastin Ashta Resort Canggu | إيستن أشتا ريزورت تشانغو | no |
| Hanging Gardens of Bali | هانغينغ غاردنز أوف بالي | no |
| Komaneka at Tanggayuda | كومانيكا آت تانغايودا | no |
| The Samaya Ubud Bali | ذا سامايا أوبود بالي | no |
| Adiwana Dara Ayu Villas | أديوانا دارا أيو فيلاز | no |
| Ubud Padi Villas | أوبود بادي فيلاز | no |
| Alaya Resort Ubud | ألايا ريزورت أوبود | no |
| Adiwana Bisma | أديوانا بيسما | no |
| The Samaya Seminyak Bali | ذا سامايا سيمينياك بالي | no |
| DISINI Luxury Spa Villas | ديسيني لاكشري سبا فيلاز | no |
| The Wolas Villas | ذا وولاس فيلاز | yes |
| Impiana Private Villas Seminyak | إمبيانا برايفت فيلاز سيمينياك | no |
| Pradha Villas Seminyak | برادا فيلاز سيمينياك | yes |
| Alila Seminyak | أليلا سيمينياك | no |
| IZE Seminyak | آيز سيمينياك | yes |

Recheck this enriched preview after the fixture step in Reproduce (from services/helm-backend):

```powershell
node --import tsx scripts/bali-pilot-import-preview.ts --check --enrichment ../../data/research/bali-enrichment-2027-03/enrichment.json ../../data/research/bali-enrichment-2027-03/preview
```

## Outcomes

| Lead | Destination | Outcome | Reason | Identity evidence still needed |
|---|---|---|---|---|
| Alila Villas Uluwatu | uluwatu | Link to existing property | Linked to user-confirmed property 3c4fd516-6f0e-452d-a40c-c523ca0a0e58 through an approved identity mapping (seed key uluwatu--alila-villas-uluwatu -> id:uluwatu:alila-villas); adapter action skip; existing fields and manual prices preserved, no update proposed. | Coordinates; Unit-level ledger items still pending: Unit identity and private pool are supported, but occupancy and area conflict across sources. Hyatt printed 12-15 Mar 2027 and 1 room, 2 guests, but only Avg/Night prices (2BR Cliff Edge IDR 55,506,150 Avg/Night, Save 10% + Breakfast); no stay total. Official address recorded. Tile complaint is about the shared pool, not the private villa pool. |
| Karma Kandara | uluwatu | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. | Read-only catalog match excluding other Karma resorts; unpublished-record match |
| Hideaway Villas Bali Uluwatu | uluwatu | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. | Read-only catalog match; unpublished-record match |
| Uluwatu Surf Villas | uluwatu | Blocked | Operator address and pin now recorded, but the unit-count conflict (37 vs 36) and the rule that named units nest under one property remain unresolved. | Operator unit count; Read-only catalog match at property level, with units nested under it; unpublished-record match |
| Mahi Mahi Villa Suites | uluwatu | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. | Operator address and coordinates; Read-only catalog match; unpublished-record match |
| Radisson Blu Bali Uluwatu | uluwatu | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. | Read-only catalog match; unpublished-record match |
| PinkCoco Uluwatu | uluwatu | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. | Coordinates from the operator or a place listing; Read-only catalog match excluding the Sanur properties; unpublished-record match |
| Ametis Villa | canggu | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. | Read-only catalog match; unpublished-record match |
| Theanna Villa and Spa | canggu | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. | Read-only catalog match; unpublished-record match |
| The Bali Dream Villa Resort Echo Beach Canggu | canggu | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Physical locality is Pererenan; the Canggu browse-region association is a separate HELM decision. | Coordinates; Read-only catalog match excluding the Seminyak sister property; unpublished-record match |
| Villa Berawa (unresolved: two candidates) | canggu | Blocked | Seed name matches two different properties (14-room Joglo resort on Jl. Pantai Berawa vs a 2BR Nova Oasis villa); both candidates stay separate and unresolved, and the seed carries only a name. | The seed's provenance, or a source tying the seed entry to one candidate; For the chosen candidate: operator page, address and coordinates; Read-only catalog match for that candidate only; the other stays a separate identity; unpublished-record match |
| Villa M Bali (Umalas) | canggu | Blocked | Browse-region decision pending: Physical locality is Umalas, Kerobokan, not Canggu; removal from the Canggu shortlist is proposed. A draft cannot be placed until that decision is made. | Browse-region decision (Canggu or another region); Read-only catalog match; unpublished-record match |
| FRii Bali Echo Beach | canggu | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. | Read-only catalog match; unpublished-record match |
| Eastin Ashta Resort Canggu | canggu | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. | Coordinates; Read-only catalog match; unpublished-record match |
| Hanging Gardens of Bali | ubud | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Same estate hosts a separately sold product; physical locality is Payangan. | Full street address and coordinates; Read-only catalog match excluding The Hidden Palace; unpublished-record match |
| Komaneka at Tanggayuda | ubud | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Brand pages may describe sibling resorts. | Read-only catalog match excluding other Komaneka resorts; unpublished-record match |
| The Samaya Ubud Bali | ubud | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Shared brand engine resolved one route to the Seminyak property (gap G-34). | Coordinates; Read-only catalog match excluding The Samaya Seminyak; record the engine code with the identity; unpublished-record match |
| Adiwana Dara Ayu Villas | ubud | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Same brand as another lead; physical locality is Payangan. | Read-only catalog match excluding Adiwana Bisma and other Adiwana properties; unpublished-record match |
| Ubud Padi Villas | ubud | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Two street addresses and two postal codes (80571, 80361) across sources. | Operator confirmation of the street address; Coordinates; Read-only catalog match; unpublished-record match |
| Alaya Resort Ubud | ubud | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Postal code and walking distance conflict across sources. | Coordinates; Read-only catalog match excluding the two sister properties; unpublished-record match |
| Adiwana Bisma | ubud | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Same brand as another lead. | Street number and coordinates; Read-only catalog match excluding Adiwana Dara Ayu; unpublished-record match |
| The Samaya Seminyak Bali | seminyak | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Shared brand engine (gap G-34); the Royal Courtyard section sits across the road from the beachside complex. | Read-only catalog match excluding The Samaya Ubud; both sections under one identity; unpublished-record match |
| DISINI Luxury Spa Villas | seminyak | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Several trading names at one address; physical locality Kerobokan Kelod versus the Seminyak browse region. | Coordinates; Read-only catalog match treating all three names as one property; unpublished-record match |
| The Wolas Villas | seminyak | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. | Coordinates; Read-only catalog match; unpublished-record match |
| Impiana Private Villas Seminyak | seminyak | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: A possible former name ('the-villas-bali-spa' review slug) is unverified; the estate spans three sections at different locations. | Operator confirmation of any former name; Coordinates of the main and sunset sections; Read-only catalog match, checking for a duplicate under the former name; unpublished-record match |
| Pradha Villas Seminyak | seminyak | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Booking engine vendor changed (gap G-34); Booking.com text says 'Seminyak Petitenget'. | Coordinates; Read-only catalog match; unpublished-record match |
| Alila Seminyak | seminyak | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Physical locality Kerobokan Kelod (Petitenget) versus the Seminyak browse region. | Coordinates; Read-only catalog match excluding Alila Villas Uluwatu; unpublished-record match |
| IZE Seminyak | seminyak | Proposed draft create, pending identity clearance | No key or approved-mapping match in the preview identity index (disposable fixture holds only Alila) and no published match reported; draft create stays pending until published and unpublished identity checks clear. Open ambiguity: Same brand runs a Canggu property. | Read-only catalog match excluding IZE Canggu; unpublished-record match |

## Import fields against helm.catalog.import.v1

Required by the contract: externalKey, destinationSlug, category, slug, nameEn, nameAr. The adapter blockers `no_source_urls`, `rating_unknown` and `coordinates_unknown` come from the seed carrying nulls; they are research gates, not contract errors. `helm_geo_not_checked` is a HELM research gate. Only `nameAr` is a contract requirement.

Labels: "in ledger" means a supported ledger claim carries the fact (provenance in preview.json) but the seed did not. "in seed" means the seed supplies it. "missing" means no ledger evidence yet; the value is blank. "conflicted" means a cited claim is in conflict; the value is blank. "candidate only" means the evidence belongs to one unresolved identity candidate, not the lead. "pending decision" means a HELM placement decision is open. "not inferred" means the value is deliberately not derived from brand or booking pages. "n/a (linked)" means the lead links to an existing property whose approved fields are preserved; ledger facts are kept as evidence only.

Coverage across all 28 rows (each line sums to 28):

| Field | Coverage |
|---|---|
| nameAr | editorial draft 24, missing 3, n/a (linked) 1 |
| destinationSlug | in seed 26, n/a (linked) 1, pending decision 1 |
| addressText | candidate only 1, conflicted 3, in ledger 22, n/a (linked) 1, verified (official only) 1 |
| coordinates | candidate only 1, conflicted 2, in ledger 11, inconclusive 1, missing 4, n/a (linked) 1, verified (corroborated) 5, verified (official only) 3 |
| sources | in ledger 27, n/a (linked) 1 |
| rating | in ledger 25, missing 2, n/a (linked) 1 |
| websiteUrl | n/a (linked) 1, not inferred 27 |
| helmGeoCheck | missing 27, n/a (linked) 1 |

| Lead | nameAr | Destination | Address | Coordinates | Sources | Rating |
|---|---|---|---|---|---|---|
| Alila Villas Uluwatu | n/a (linked) | n/a (linked) | n/a (linked) | n/a (linked) | n/a (linked) | n/a (linked) |
| Karma Kandara | editorial draft | in seed | in ledger | in ledger | 6 in ledger | 1 claim(s) in ledger |
| Hideaway Villas Bali Uluwatu | editorial draft | in seed | in ledger | in ledger | 12 in ledger | 1 claim(s) in ledger |
| Uluwatu Surf Villas | missing | in seed | verified (official only) | verified (official only) | 5 in ledger | missing |
| Mahi Mahi Villa Suites | editorial draft | in seed | in ledger | verified (corroborated) | 8 in ledger | 1 claim(s) in ledger |
| Radisson Blu Bali Uluwatu | editorial draft | in seed | in ledger | in ledger | 5 in ledger | 1 claim(s) in ledger |
| PinkCoco Uluwatu | editorial draft | in seed | in ledger | missing | 8 in ledger | missing |
| Ametis Villa | editorial draft | in seed | in ledger | in ledger | 7 in ledger | 1 claim(s) in ledger |
| Theanna Villa and Spa | editorial draft | in seed | in ledger | in ledger | 10 in ledger | 1 claim(s) in ledger |
| The Bali Dream Villa Resort Echo Beach Canggu | editorial draft | in seed | in ledger | verified (corroborated) | 8 in ledger | 1 claim(s) in ledger |
| Villa Berawa (unresolved: two candidates) | missing | in seed | candidate only | candidate only | 8 in ledger | 1 claim(s) in ledger |
| Villa M Bali (Umalas) | missing | pending decision | in ledger | in ledger | 9 in ledger | 1 claim(s) in ledger |
| FRii Bali Echo Beach | editorial draft | in seed | in ledger | in ledger | 9 in ledger | 1 claim(s) in ledger |
| Eastin Ashta Resort Canggu | editorial draft | in seed | in ledger | conflicted | 4 in ledger | 1 claim(s) in ledger |
| Hanging Gardens of Bali | editorial draft | in seed | in ledger | inconclusive | 15 in ledger | 1 claim(s) in ledger |
| Komaneka at Tanggayuda | editorial draft | in seed | in ledger | in ledger | 13 in ledger | 1 claim(s) in ledger |
| The Samaya Ubud Bali | editorial draft | in seed | in ledger | missing | 14 in ledger | 1 claim(s) in ledger |
| Adiwana Dara Ayu Villas | editorial draft | in seed | in ledger | in ledger | 11 in ledger | 1 claim(s) in ledger |
| Ubud Padi Villas | editorial draft | in seed | conflicted | verified (corroborated) | 10 in ledger | 1 claim(s) in ledger |
| Alaya Resort Ubud | editorial draft | in seed | in ledger | missing | 11 in ledger | 1 claim(s) in ledger |
| Adiwana Bisma | editorial draft | in seed | in ledger | verified (official only) | 7 in ledger | 1 claim(s) in ledger |
| The Samaya Seminyak Bali | editorial draft | in seed | in ledger | in ledger | 10 in ledger | 1 claim(s) in ledger |
| DISINI Luxury Spa Villas | editorial draft | in seed | conflicted | verified (corroborated) | 14 in ledger | 1 claim(s) in ledger |
| The Wolas Villas | editorial draft | in seed | in ledger | verified (official only) | 13 in ledger | 1 claim(s) in ledger |
| Impiana Private Villas Seminyak | editorial draft | in seed | in ledger | conflicted | 13 in ledger | 1 claim(s) in ledger |
| Pradha Villas Seminyak | editorial draft | in seed | in ledger | verified (corroborated) | 10 in ledger | 1 claim(s) in ledger |
| Alila Seminyak | editorial draft | in seed | conflicted | missing | 11 in ledger | 1 claim(s) in ledger |
| IZE Seminyak | editorial draft | in seed | in ledger | in ledger | 8 in ledger | 1 claim(s) in ledger |

## Database checks

Catalog and pricing tables changed during the preview: none (54 tables fingerprinted in read-only transactions). Alila after preview: 3c4fd516-6f0e-452d-a40c-c523ca0a0e58, id:uluwatu:alila-villas. Manual rate rows on Alila fixture units: 1. Published Bali destinations: none.

## Reproduce

```powershell
docker run -d --name helm-qa-bali-preview -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55539:5432 postgres:15.14
$env:HELM_EXPANSION_IDENTITY_DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:55539/helm_qa_bali_preview"
# from services/helm-backend
node --import tsx scripts/bali-pilot-import-preview-fixture.ts $env:HELM_EXPANSION_IDENTITY_DATABASE_URL
node --import tsx scripts/bali-pilot-import-preview.ts --check   # compare with saved preview, writes nothing
node --import tsx scripts/bali-pilot-import-preview.ts           # rewrite this checkpoint
docker rm -f helm-qa-bali-preview
```

Focused verification (runs both scripts on fresh databases, including an ownership refusal and a failing --check on a changed copy):

```powershell
$env:HELM_EXPANSION_TEST_SERVER_URL = "postgres://postgres:postgres@127.0.0.1:55539/postgres"
node --import tsx --test --test-concurrency=1 test/bali-pilot-import-preview.integration.test.ts
```

The fixture script writes only to a loopback helm_qa_ database. It marks each database it creates and refuses to recreate an existing database without that marker. Both scripts refuse non-loopback hosts, non-helm_qa_ names and the local Supabase database port 54322. The preview script reads in read-only transactions.
