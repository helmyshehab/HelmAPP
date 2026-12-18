# Seminyak research pilot: villas and hotel alternatives (batch 1)

Status: research only. Not publishable. No database writes, no shared catalog access, no live SerpApi, no publication, no UI or traveler changes, no code changes. Not committed, not pushed.
Seed: `data/research/helm_expansion_seed_v2.json`. SHA-256 `17042FB8DBC18F3E9C519B93DA1E7657C680FE530E06D5F0B34AD6EEEA2E49AE`, unchanged (checked 2026-12-18).
Template: `data/research/canggu-pilot-2027-03/`. Checked: 2026-12-18. Machine-readable ledger: `proposed-normalized-records.json`. Browser handoff: `live-check-handoff.json`. Claim IDs below (for example `SS-05`) refer to the ledger.

## Target and rules

- Stay: check-in 2027-03-12, check-out 2027-03-15 (3 nights), 2 adults, 0 children.
- A comparable total is filled only when dates, party, unit, availability, rate eligibility, public access, mandatory-fee completeness, and booking terms are all verified. Otherwise it stays blank.
- Off-date, undated, "from", and aggregate prices are kept separate from March observations.
- The first pass used public web search and page fetches only. A follow-up on 2026-12-18 used a signed-out live browser on each official engine and stopped at the rate list or rate details. No guest details, reservation, or payment were entered anywhere.
- Public reviewer names are not recorded. Reviews are cited by source, date, and finding. Operator replies are kept apart from guest reports.

## Neighborhood and Seminyak association

| Lead | Observed area | Associate with Seminyak |
| --- | --- | --- |
| The Samaya Seminyak | Jl. Laksmana beachfront, Seminyak Beach (`SS-01`); Royal Courtyard villas across the main road (`SS-03`) | Yes |
| DISINI Luxury Spa Villas | Jl. Mertasari 28. Operator says Seminyak; association listing and TripAdvisor say Kerobokan Kelod (`DS-01`) | Yes. Seminyak browse region, sub-area **Petitenget (Kerobokan Kelod)** |
| The Wolas Villas | Jl. Yudistira 18, Kunti 2, inland Seminyak; weak location scores (`WO-01`) | Yes (inland Kunti) |
| Impiana Private Villas Seminyak | Lobby at Jl. Kunti I No. 118X (`IP-01`); standard 1BR villas in a separate buggy-linked "sunset" section (`IP-02`) | Yes. Unit section must be recorded |
| Pradha Villas Seminyak | Jalan Kayu Jati I No. 5, central Seminyak; Booking.com text says "Seminyak Petitenget" (`PR-01`) | Yes |
| Alila Seminyak (hotel alt.) | Jalan Taman Ganesha No. 9, Petitenget; TripAdvisor: Kerobokan Kelod (`AS-01`) | Yes. Sub-area **Petitenget (Kerobokan Kelod)** |
| IZE Seminyak (hotel alt.) | Jl. Kayu Aya No. 68, Oberoi/Laksmana (`IZ-01`) | Yes |

Recorded decisions (research ledger only; not applied to the catalog or the seed, see `browse_region_decisions` in the JSON):

- **Petitenget (Kerobokan Kelod)** is a distinct sub-area inside HELM's Seminyak browse region. Alila and Disini are filed there because their administrative village is Kerobokan Kelod while operators market them as Seminyak or Petitenget.
- No lead was found outside greater Seminyak, so no shortlist removal is proposed.
- No seed name maps to more than one property. The Samaya brand also runs an Ubud property, but the seed name maps only to the Seminyak one (`SS-02`). Impiana's Booking.com review slug suggests a former name that was not verified (`IP-12`).

Existing HELM identity matches: **pending for all seven leads.** The shared catalog was not checked, and no identity dry run was run in this batch.

## March 12-15 2027, 2 adults: check results

All seven leads were checked live on 2026-12-18. Six show an exact-date three-night public price observation; Alila shows average nightly rates only, so its three-night total is not a displayed figure (`AS-L02`); a follow-up found no nightly breakdown or stay total in the public rate details either (`AS-L06`). Impiana and IZE were followed further for fees and eligibility: Impiana to the extras step (`IP-L06`), IZE to its Early Bird booking conditions (`IZ-L06`). The rows are in the live-check section below. All-in ranking: **empty.** Comparable total: blank for every lead.

The first pass could not price any lead by page fetch (`SS-14`, `DS-14`, `WO-10`, `IP-10`, `PR-11`, `AS-11`, `IZ-08`). Those dated-price questions are now answered or narrowed in the ledger (`SS-15`, `DS-16`, `WO-13`, `IP-13`, `PR-14`, `AS-13`, `IZ-11`).

### Comparison blockers for each displayed price

| Blocker | Leads | Claim |
| --- | --- | --- |
| `mandatory_fee_completeness_unknown` | All seven (guest-details and payment steps not reached). Impiana showed no mandatory extra through the extras step; Alila's policy says tax and service apply unless stated | `DS-L05`, `PR-L02`, `AS-L02`, `AS-L07`, `IP-L06`, `IZ-L06` |
| `members_only_eligibility_unresolved` | Pradha, IZE (unlabelled member or agent plans); Alila member plans only | `PR-L04`, `IZ-L03`, `AS-L03` |
| `booking_window_or_package_restrictions_unverified` | Samaya, Impiana (plan renamed 'Best Available Rate' in the cart), IZE | `SS-L05`, `IP-L04`, `IP-L07`, `IZ-L03` |
| Deadline timezone or time missing or contradictory | Samaya, Impiana (WIB), Wolas (date only), IZE (no time) | `SS-L03`, `IP-L03`, `WO-L03`, `IZ-L04` |
| Unit location or pool not tied to the rate | Samaya; Impiana section only (pool and occupancy now confirmed on the engine) | `SS-L06`, `IP-13` |
| No stay total printed | Wolas (per night), Alila (average per night, also in rate details) | `WO-L02`, `AS-L02`, `AS-L06` |

### Kept separate (not March observations)

- Samaya: Expedia aggregate, as of 14 Dec 2026, 1 night on 15 Dec 2026 from S$523 including taxes and fees (`SS-16`).
- Wolas: Expedia aggregate, as of 10 Dec 2026, 1 night on 10 Jan 2027 from S$142; Villas To Go "from 818181IDR", undated (`WO-11`).
- Optional extras, never part of a 2-adult total: Samaya extra bed IDR 1,000,000 net (`SS-07`); Disini extra bed Rp 600,000 (`DS-08`); Pradha extra bed Rp 400,000 and child Rp 175,000 (`PR-10`).

<!-- live-checks:start -->
## Live browser checks (12-15 March 2027, 2 adults, 0 children)

Captured in a signed-out browser session on the public engine. These rows replace the earlier server-fetch and pending March entries; the earlier captures remain in the ledger as prior sources. Every displayed total is a public observation; the comparable total stays blank for every row. The session stopped at the rate list or rate details, before guest details.

| Property | Unit | Rate plan | Displayed 3-night total | Taxes, service, fees | Access | Cancellation or restriction | Comparable total | Claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| The Samaya Seminyak | One Bed Room Pool Villa | Best Flexible Rate | IDR 44,286,000 | Incl. 21% tax & service (IDR 7,686,000) | Public, signed out | Free before 26 Feb 2027 12:00 PM WIB (timezone conflict) | blank | `SS-L01`, `SS-L02`, `SS-L03`, `SS-L06` |
| The Samaya Seminyak | One Bed Room Pool Villa | Book Early, Save More (-45%) | IDR 24,357,300 | Incl. taxes & fees IDR 4,227,300 | Public; window not shown | Non-cancellable, pay now | blank | `SS-L05` |
| The Samaya Seminyak | Three Bedroom Royal Courtyard (6 persons) | Best Flexible Rate | IDR 92,928,000 | Incl. taxes & fees IDR 16,128,000 | Public | Cancellable | blank | `SS-L04` |
| DISINI Luxury Spa Villas | 1BR Luxury Spa Villa, private pool | Best Available Rate | IDR 17,550,000 | Taxes included, not itemized | Public standard rate | Prepaid; 50% fee window depends on unstated season | blank | `DS-L01`, `DS-L02`, `DS-L03`, `DS-L04`, `DS-L05` |
| DISINI Luxury Spa Villas | 1BR Luxury Spa Villa, private pool | Love in Paradise Getaway (promo) | IDR 6,160,050 | Taxes included, not itemized | Public promotion | Non-refundable | blank | `DS-L03` |
| The Wolas Villas and Spa | 1BR Royal Pool Villa (private pool) | Room With Daily Breakfast | IDR 11,730,043 (sum of displayed nightly rates; no total printed) | Incl. 10% service + 11% VAT (IDR 2,035,792) | Public, signed out | Free before 25 Feb 2027 (date only, timezone unverified) | blank | `WO-L01`, `WO-L02`, `WO-L03` |
| The Wolas Villas and Spa | 1BR Royal Pool Villa (private pool) | Book Now Stay Later (two variants) | IDR 1,829,887 or 1,875,634 per night | One variant shows taxes IDR 976,569 | Public promotion | Free subject to conditions | blank | `WO-L04` |
| Impiana Private Villas Seminyak | One Bedroom Villa | Stay minimum 3 nights | IDR 12,393,000 | Incl. taxes & fees IDR 2,150,851.24 (21%) | Public, signed out | Free before 10 Feb 2027 00:00 WIB (timezone conflict) | blank | `IP-L01`, `IP-L02`, `IP-L03`, `IP-L05`, `IP-L06`, `IP-L07` |
| Impiana Private Villas Seminyak | Two Bedroom Villa | Stay minimum 3 nights | IDR 18,468,000 | Incl. taxes & fees IDR 3,205,190.08 | Public | Cancellable (detail not opened) | blank | `IP-L02`, `IP-L05` |
| Impiana Private Villas Seminyak | One Bedroom Villa | Impiana Signature Getaway (Deal of the Day) | IDR 12,163,500 | Incl. taxes & fees IDR 2,111,020.66 | Public deal | Cancellable | blank | `IP-L04` |
| Pradha Villas Seminyak | One Bedroom Pool Villas | RACK RATE (refundable to 14 days) | IDR 16,500,000 | Taxes stated included, not itemised | Signed out; agent-type form fields | 100% if <14 days before arrival | blank | `PR-L01`, `PR-L02`, `PR-L03` |
| Pradha Villas Seminyak | One Bedroom Pool Villas | Late Escape Deals Room Only | IDR 6,230,400 | Taxes stated included | Eligibility unclear | Non Refundable | blank | `PR-L02`, `PR-L04` |
| Pradha Villas Seminyak | Two Bedroom Pool Villas | RACK RATE | IDR 23,700,000 | Taxes stated included | Signed out | Rack terms | blank | `PR-L02` |
| Alila Seminyak | Terrace Suite, 1 King Bed | Standard Rate | — | Not shown (avg/night IDR 6,997,320) | Public ('Regularly published') | 3 days before arrival day 23:59 local, or 1 night | blank | `AS-L01`, `AS-L02`, `AS-L04` |
| Alila Seminyak | Terrace Suite, 1 King Bed | Member Adv Purchase with Breakfast | — | Not shown (avg/night IDR 5,603,381) | World of Hyatt members | Non-refundable | blank | `AS-L03`, `AS-L04` |
| Alila Seminyak | Alila Penthouse (private pool) | Advance Purchase with Breakfast | — | Not shown (avg/night IDR 51,317,609) | Public | Not opened | blank | `AS-L05` |
| IZE Seminyak | Deluxe Double Room with Pool Access | Early Bird 60 Days, Room Only | IDR 5,522,688 | Tax & service stated included | Unclear (member-only banner); validity text says Oct-Dec 2026 | Non-refundable; total charged on cancel, change or no-show | blank | `IZ-L01`, `IZ-L02`, `IZ-L03`, `IZ-L06` |
| IZE Seminyak | Deluxe Double Room with Pool Access | Flexible (price from) | IDR 7,159,040 | Tax & service stated included | Unclear | Free until 03/04/2027 (no time) | blank | `IZ-L02`, `IZ-L04`, `IZ-L05` |

- **The Samaya Seminyak** (2026-12-18T14:42:00Z, `S-SS-LIVE-DEDGE`): Dates and 2 adults printed (`SS-L01`); the 21% inclusive arithmetic matches (`SS-L02`). The deadline is stated in WIB although Bali uses WITA (`SS-L03`). The larger unit offered is a three-bedroom Royal Courtyard with no two-bedroom option (`SS-L04`). Advance-purchase eligibility (`SS-L05`) and the priced 1BR's location and pool (`SS-L06`) remain open.
- **DISINI Luxury Spa Villas** (2026-12-18T14:46:00Z, `S-DS-LIVE-BOOKNPAY`): Dates and Adult 2 / Children 0 displayed (`DS-L01`). Only a one-bedroom private-pool villa is sold (`DS-L02`), so the larger-layout test cannot run here. The standard rate is IDR 17,550,000 (`DS-L03`), but its penalty window depends on an unstated season (`DS-L04`) and fees are not itemized (`DS-L05`). The engine address is Kerobokan Kelod (`DS-L06`).
- **The Wolas Villas and Spa** (2026-12-18T14:50:00Z, `S-WO-LIVE-DEDGE`): The handoff URL failed; the official offer-link format worked (`WO-L01`). The engine prints nightly rates, not a stay total; the sum matches the tax line (`WO-L02`). The date-only cancellation deadline (`WO-L03`), duplicate promotion names (`WO-L04`), and the Grand Royal's 'pool view' wording with no two-bedroom villa offered (`WO-L05`) remain open.
- **Impiana Private Villas Seminyak** (2026-12-18T14:53:00Z, `S-IP-LIVE-DEDGE`): Dates and 2 adults printed (`IP-L01`); the 21% inclusive arithmetic matches for the 1BR and 2BR (`IP-L02`). Follow-up: the engine's room details confirm a 190 m2 One Bedroom Villa with a private pool for up to 3 persons (`IP-L05`), and the extras-step cart splits the included 21% into service and VAT with no mandatory extra (`IP-L06`), but the cart renames the plan 'Best Available Rate' (`IP-L07`). The WIB deadline in a WITA destination (`IP-L03`), the plan-label conflict, and deal bundles (`IP-L04`) keep comparable totals blank.
- **Pradha Villas Seminyak** (2026-12-18T15:05:00Z, `S-PR-LIVE-BOOKNPAY`): The handoff link had expired (`PR-L05`); the site's form led to Book N Pay, which echoed the dates and 2 adults, 0 children (`PR-L01`). Taxes are said to be included but are not itemised (`PR-L02`), and the discounted plans' eligibility is unclear (`PR-L04`), so comparable totals stay blank.
- **Alila Seminyak** (2026-12-18T15:12:00Z, `S-AS-LIVE-HYATT`): Hyatt shows average nightly rates only, without a stay total or taxes before the booking step (`AS-L02`). A follow-up found no per-night breakdown in the public rate panel (`AS-L06`), and the policies page says prices are subject to tax and service unless stated, so the averages are presumed to exclude them; no resort fee is named (`AS-L07`). The Standard Rate needs no sign-in; member plans do (`AS-L03`). The Penthouse is the only unit described with a private pool (`AS-L05`). The stay total stays blank.
- **IZE Seminyak** (2026-12-18T15:20:00Z, `S-IZ-LIVE-BOOKCORE`): Dates and 2 adults printed (`IZ-L01`). The Early Bird plan says it is valid for stays only until 20 Dec 2026 but is offered for March 2027, and member-only plans are not labelled (`IZ-L03`). The pool is shared by a room category, not private (`IZ-L05`). Follow-up: the Early Bird booking conditions confirm a non-refundable total and name no membership requirement or added fee, but the Flexible conditions did not open and tax and service are not itemised (`IZ-L06`). The same engine lists a separate IZE Canggu property, kept apart from this lead (`IZ-L07`).
<!-- live-checks:end -->

## Exact unit, private pool, and capacity

- **Samaya One Bedroom Pool Villa:** 220 sqm, king bed (`SS-04`). Private pool 3m x 10m per the operator, with guest corroboration in 2026 (`SS-05`); Expedia's "private plunge pool" label conflicts with that (`SS-06`). Maximum 2 adults + 1 child below 12 (`SS-07`). The 2BR Royal Courtyard Villa conflicts: 410 vs 400 sqm, and the operator page also calls it the largest villa with three bedrooms (`SS-08`). Expedia lists a 3BR courtyard villa (`SS-09`). Some rear courtyard pools have a fixed roof (`SS-10`).
- **Disini One-Bedroom Luxury Spa Villa:** 192 m2, king (`DS-04`). Private infinity pool in a walled garden, about 1.5 m deep per a guest (`DS-06`); Booking.com's "Indoor swimming pool" label conflicts (`DS-07`). Occupancy conflicts, 2 vs 3, and child policy conflicts (`DS-08`). No two-bedroom unit was found, and the 3BR appears only in a 2024 editorial and an aggregator headline (`DS-05`). Villa count conflicts, 22 vs 28 rooms (`DS-03`).
- **Wolas:** 16 x 1BR and 2 x 2BR, each with a private pool (`WO-02`, `WO-07`); 1BR 200 sq m, 2BR 300 sq m (`WO-04`). OTA labels say 1BR sleeps 3 and 2BR sleeps 6 (`WO-05`); operator occupancy is pending (`WO-06`). Pool size not stated.
- **Impiana:** One-Bedroom Villa 200 sqm, king (`IP-04`); Two Bedrooms Villa over 400 sqm, sleeps up to six (`IP-05`). Private pools per the operator with 2026 guest corroboration (`IP-06`). An agency says the 1BR sleeps three, but a guest booked for 3 was charged for the third breakfast (`IP-07`). Standard 1BR villas sit in a separate section (`IP-02`).
- **Pradha:** 11 villas, 3 x 1BR and 8 x 2BR, each with a private pool and whirlpool (`PR-02`, `PR-07`). The OTA 1BR may be a 2BR with one bedroom locked and a shared living area (`PR-04`). Sizes and occupancy conflict across OTAs (`PR-05`). The OTA 4BR is not in the operator inventory (`PR-06`).
- **Alila and IZE:** hotel alternatives. Alila's only private pool is the Penthouse (`AS-03`); Deluxe size and suite occupancy conflict (`AS-04`, `AS-05`). IZE has no private pool; its ground-floor pool is shared by the 7 Deluxe Pool Rooms (`IZ-05`).

## Recent recurring complaints

- **Samaya** (`SS-11`): ageing villas (Sep and Nov 2026), weddings closing the beachfront deck (Oct 2026), Royal Courtyard distance from the sea (Jul 2026), salty water, and party-area night noise. Operator replies captured (`SS-12`). Most 2026 reviews are strongly positive.
- **Disini** (`DS-09`, `DS-10`, `DS-11`): maintenance across four sources (dated bathrooms, AC failures, blackouts, no hot water), nightclub and road noise across five sources (mostly the no-pool bungalows), and mosquitoes. No operator reply captured (`DS-15`).
- **Wolas** (`WO-08`): mosquitoes and ageing villas (broken tiles, mould) through Jul 2026, and a poor-surroundings complaint in Oct 2026. No operator reply captured (`WO-12`).
- **Impiana** (`IP-08`): rats in a Sunset-section villa (Jun 2026), mosquitoes, dated kitchens and lighting, and confusion about split sections. No operator reply captured (`IP-11`).
- **Pradha** (`PR-08`): adjacent-restaurant music until about 10:30 pm, ageing fittings, cold breakfast, and an Aug 2026 one-star report. No operator reply captured (`PR-13`).
- **Alila** (`AS-07`): beach-club bass in rear rooms (2022 stays to an Oct 2026 editorial); Nov 2026 mould and food poisoning, with a reply (`AS-08`).
- **IZE** (`IZ-06`): street and nightclub noise in the street-facing pool rooms, and a basic breakfast.

## Verdicts

| Lead | Type | Verdict | Main reason |
| --- | --- | --- | --- |
| The Samaya Seminyak | Villa | Keep for further review | Beachfront Seminyak; 1BR unit, 3m x 10m private pool, and capacity supported with 2026 guest corroboration; live price captured, no 2BR offered for the dates (`SS-04`, `SS-05`, `SS-07`, `SS-L02`, `SS-L04`) |
| DISINI Luxury Spa Villas | Villa (Petitenget sub-area) | Pending | Area label conflict; only 1BR sold on the engine; occupancy conflict; recurring maintenance and noise complaints; season-dependent cancellation (`DS-01`, `DS-L02`, `DS-08`, `DS-09`, `DS-L04`) |
| The Wolas Villas | Villa | Pending | Units and pools supported, but operator occupancy missing, recurring complaints, weak location; no 2BR offered and no stay total printed (`WO-01`, `WO-06`, `WO-08`, `WO-L02`, `WO-L05`) |
| Impiana Private Villas Seminyak | Villa | Keep for further review | 1BR and 2BR units and private pools supported with guest corroboration; live prices captured; engine confirms the 1BR private pool; priced unit section still not shown and the cart renames the plan (`IP-04`, `IP-05`, `IP-06`, `IP-L02`, `IP-L05`, `IP-L07`) |
| Pradha Villas Seminyak | Villa | Pending | 1BR may be a lock-off of a 2BR; no 4BR offered; discounted-plan eligibility unclear; recurring restaurant music (`PR-04`, `PR-14`, `PR-L04`, `PR-08`) |
| Alila Seminyak | Hotel alternative (Petitenget sub-area) | Pending | No private pool except the Penthouse; recurring beach-club noise; member and public plans separated, but no stay total or nightly breakdown before the reservation page (`AS-03`, `AS-07`, `AS-L03`, `AS-L02`, `AS-L06`) |
| IZE Seminyak | Hotel alternative | Pending | No private pool; category-shared pool; street noise; occupancy unknown; member plans unlabelled (`IZ-05`, `IZ-06`, `IZ-09`, `IZ-L03`) |

Reject: none.

## Canggu workflow transfer

Transferred cleanly:

- Ledger shape, claim statuses with pending reasons, blocker codes, and the validator checks.
- Keeping off-date, aggregate, and optional-extra prices out of March observations.
- The neighborhood check, which found a Kerobokan Kelod labeling issue for two leads (recorded as a sub-area, as Canggu did for Pererenan).

Needed changes for Seminyak:

- The first pass was web-fetch only. Every direct engine (D-EDGE for Samaya, Wolas, and Impiana; booknpay; reservation-system.net; Hyatt; LifestyleRetreats bookcore) either needs JavaScript or refused the fetch, and Booking.com dated URLs render no prices without JavaScript. All dated checks moved to a live browser pass.
- In the live pass, two handoff links failed: Wolas needed the operator's offer-link format, and Pradha's reservation-system.net link had expired, with the site's form now posting to Book N Pay. IZE's dated URL pattern came from the site's availability button. Hyatt defaulted to USD and needed IDR selected.
- Unit location became a per-unit question: Samaya's courtyard villas, Impiana's sections, and Alila's bridge building are each away from the property address.
- Unit configuration needed its own check: Pradha's 1BR may be a locked-off 2BR.
- Pool exclusivity needed a third reading: IZE's "exclusive" pool is shared by a room category.
- Complaints needed unit or section scope: Disini's noise reports come mostly from the no-pool bungalows.

## New contract gaps

Full text is in the JSON (`contract_gaps`). These extend G-01 to G-24 from the Uluwatu and Canggu ledgers. IDs G-25 to G-29 are reserved for another batch.

| ID | Gap | Blocks comparison |
| --- | --- | --- |
| G-30 | No unit-level location inside a multi-site property (section, compound, building) | No |
| G-31 | No sold-configuration field for lock-off units (bedroom locked, living area shared) | Yes |
| G-32 | Pool access has no state for a pool shared by a room category | No |
| G-33 | Complaints are not scoped to the unit type or section they concern | No |
| G-34 | The booking-engine property code behind a price has no verified mapping (the first Samaya Ubud route on the shared brand engine opened Samaya Seminyak, idbal27608, while the dated Ubud page form reached idbal27609; Pradha link expired and moved vendor) | Yes |

G-29 (cancellation deadline timezone and instant) is recorded in the Ubud ledger; Samaya and Impiana (WIB) and Wolas (date only) are further examples.

Existing gaps seen again: G-03, G-04, G-08, G-09, G-10, G-11, G-12, G-13, G-14, G-15, G-16, G-17, G-20, G-21, G-22, G-23, G-24, G-27. See `canggu_and_uluwatu_gaps_reobserved` in the JSON for Seminyak examples.

## Pending (not recovered)

These claims stay in the ledger with a reason. They are not used in comparison.

- Samaya: priced 1BR location and pool not tied to the rate (`SS-L06`).
- Disini: fee itemization (`DS-L05`), operator reply (`DS-15`).
- Wolas: operator occupancy (`WO-06`), operator reply (`WO-12`), deadline time and timezone (`WO-L03`).
- Impiana: operator reply (`IP-11`), priced unit section (`IP-13`).
- Pradha: operator reply (`PR-13`).
- Alila: three-night total and taxes; the public rate details show averages only (`AS-13`, `AS-L06`).
- IZE: occupancy (`IZ-09`); Flexible plan conditions and an itemised summary (`IZ-L06`).

Resolved or narrowed by the live session: dated prices for Samaya, Disini, Wolas, Pradha, and IZE (`SS-15`, `DS-16`, `WO-13`, `PR-14`, `IZ-11`); Alila member vs public labels (`AS-12`); IZE member labelling, now a conflict (`IZ-10`). The follow-up confirmed the Impiana 1BR private pool on the engine (`IP-L05`) and found no mandatory extra in its cart (`IP-L06`).

## Not done

- No SerpApi calls, no database writes, no shared catalog check, no publication, no UI or traveler changes, no code changes, no commit, push, or PR. The browse-region and sub-area decisions are recorded in this research ledger only and are not applied to the catalog or the seed.
- No guest details, reservation, or payment on any engine; live checks stopped at the rate list, rate details, or (Impiana) the extras-step cart, which was emptied. No supplier-confirmed quote.
- OTA dated URLs in the handoff were not opened, except the Pradha Booking.com URL in the first pass (`PR-12`).
- Full review pages were not opened for every platform; several review findings come from search-result excerpts, which the source ledger notes.
