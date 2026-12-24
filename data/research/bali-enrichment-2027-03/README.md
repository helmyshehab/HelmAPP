# Bali enrichment batch (draft only), March 2027 pilot

Research evidence only. Apply is not authorized, Bali stays unpublished, and exact-room stays stay off. Nothing here was written to a shared database. No SerpApi, supplier calls, bookings or payments were used.

- Baseline: `data/research/bali-import-preview-2027-03/preview.json` (28 leads, main at `3784d3b`).
- Evidence: `enrichment.json`, checked 2026-12-24. Every fetch is listed under `sourceChecks` (45 requests, 28 returned 2xx) with URL, final URL, HTTP status, time and SHA-256 of the body.
- Updated draft preview: `preview/` (rebuilt on a disposable Postgres with `--enrichment`; `--check` passes).
- Rerun source: `enrichment.json` is the saved record and the only input for reruns. The one-off fetch helpers were not kept, and reruns never refetch a source. The preview records the file's SHA-256 (LF-normalized), and `--check` fails if the file changes. New evidence means a new dated enrichment file and a regenerated preview, not edits to this one.

## Rerun

```powershell
docker run -d --name helm-qa-bali-preview -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55539:5432 postgres:15.14
$env:HELM_EXPANSION_IDENTITY_DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:55539/helm_qa_bali_preview"
# from services/helm-backend
node --import tsx scripts/bali-pilot-import-preview-fixture.ts $env:HELM_EXPANSION_IDENTITY_DATABASE_URL
node --import tsx scripts/bali-pilot-import-preview.ts --check --enrichment ../../data/research/bali-enrichment-2027-03/enrichment.json ../../data/research/bali-enrichment-2027-03/preview
docker rm -f helm-qa-bali-preview
```

The runner refuses to write an enriched preview into the baseline folder (`data/research/bali-import-preview-2027-03`), so the baseline `--check` stays as it was. Every run fingerprints all catalog and pricing tables in read-only transactions and fails if any of them change.

## Rules applied

- **Coordinates.** Accepted from an operator place pin, explicit operator coordinates, or a labelled operator map centre with a span under 5 km. "Corroborated" means an independent OpenStreetMap match with the same name lies within 500 m. "Official only" means no independent match names the property. "Conflicted" means an independent match lies more than 500 m away, or two official pins are more than 150 m apart. Conflicted, inconclusive and missing values stay blank.
- **Addresses.** Carried forward only when the operator source is consistent and nothing contradicts the street or locality. Otherwise the field stays blank with the conflict recorded.
- **Arabic names.** No operator publishes an Arabic name for any of the 24 drafts. Radisson's Arabic site shows only the Latin name for Bali, Hyatt has no Arabic site, and the other operators have no Arabic pages. Each draft carries a consistent glossary transliteration labelled `editorial_draft`. Travel-site renderings, which are not official, are kept as references for Alila Seminyak and Eastin. Six names are flagged for a pronunciation review: Hideaway, Theanna, FRii, Wolas, Pradha and IZE. Alila Villas Uluwatu is linked, so its approved fields are untouched.

## Map pins

| Lead | Result | Official source | Independent check |
|---|---|---|---|
| Mahi Mahi Villa Suites | verified, corroborated | mahimahibingin.com/contact (labelled map, 2.0 km span) | OSM match 276 m |
| The Bali Dream Villa Resort | verified, corroborated | thebalidreamvillaresort.com/contact | OSM match 129 m |
| Ubud Padi Villas | verified, corroborated | ubudpadivillas.com/contact, place link | OSM match 5 m |
| DISINI Luxury Spa Villas | verified, corroborated | disinivillas.com/contact | OSM match 14 m |
| Pradha Villas Seminyak | verified, corroborated | pradhavillas.com/location (labelled map) | OSM match 243 m |
| Uluwatu Surf Villas | verified, official only | uluwatusurfvillas.com/contact, place link | nearest OSM match is a different property |
| Adiwana Bisma | verified, official only | adiwanahotels.com Bisma page, place link | no named match |
| The Wolas Villas | verified, official only | thewolasvillas.com | no named match |
| Eastin Ashta Resort Canggu | conflicted, blank | eastinhotelsresidences.com | two official pins 321 m apart |
| Impiana Private Villas Seminyak | conflicted, blank | impianaseminyak.com/location | OSM match 624 m away |
| Hanging Gardens of Bali | inconclusive, blank | hanginggardensofbali.com/contact-us | map centred at a 37 km span |
| PinkCoco Uluwatu | missing | pinkhotels.com refused connections twice | not used without an official source |
| The Samaya Ubud | missing | contact page gives Banjar Baung, Desa Sayan with no pin | none |
| Alaya Resort Ubud | missing | pages give Jl. Hanoman with no pin | OSM labels the street Jalan Raya Pengosekan |
| Alila Seminyak | missing | Hyatt returned HTTP 429 three times | none |

## Addresses

| Lead | Result | Evidence |
|---|---|---|
| Uluwatu Surf Villas | verified, official only: Jalan Pantai Suluban, Uluwatu, Pecatu, Bali | Operator contact page; no independent source names the property |
| Ubud Padi Villas | conflicted, blank | The operator contact page lists both Jl. Raya Lungsiakan, Kedewatan and Jl. Pura Ulun Carik No. 4; OSM gives Jalan Raya Kedewatan |
| DISINI Luxury Spa Villas | conflicted, blank | Jalan Mertasari 28 agrees; the operator says Seminyak 80361, while the booking engine (ledger DS-L06) and OSM say Kerobokan Kelod |
| Alila Seminyak | conflicted, blank | Hyatt gives Jalan Taman Ganesha No. 9, Petitenget, Seminyak 80361; OSM gives 9 Jalan Petitenget, Kerobokan Kelod |

## Destinations and holds

- **Villa M Bali Umalas:** the browse-region decision stays pending. It is still blocked.
- **The Bali Dream Villa Resort** (Pererenan) and **Pradha Villas** (Kerobokan Kelod): locality noted; destination assignments are unchanged.
- **Villa Berawa:** unresolved. The official domain refused connections, so the intended property is still unconfirmed and both candidates stay separate.
- **Uluwatu Surf Villas:** the location blocker is cleared with official-only evidence. It stays blocked on the unit-count conflict (37 vs 36) and the rule that named units nest under one property.
- **Unpublished matching:** all 27 non-Alila leads stay pending a read-only match against unpublished catalog records.
