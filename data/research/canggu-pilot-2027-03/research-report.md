# Canggu research pilot: villas and hotel alternatives (batch 1)

Status: research only. Not publishable. No database writes, no shared catalog access, no live SerpApi, no publication, no UI or traveler changes, no code changes. Committed locally as a research-only record; not pushed.
Seed: `data/research/helm_expansion_seed_v2.json`. SHA-256 `17042FB8DBC18F3E9C519B93DA1E7657C680FE530E06D5F0B34AD6EEEA2E49AE`, unchanged (checked 2026-12-18).
Template: `data/research/uluwatu-pilot-2027-03/`. Checked: 2026-12-18. Machine-readable ledger: `proposed-normalized-records.json`. Claim IDs below (for example `A-06`) refer to that file.

## Target and rules

- Stay: check-in 2027-03-12, check-out 2027-03-15 (3 nights), 2 adults, 0 children.
- A comparable total is filled only when dates, party, unit, availability, rate eligibility, and mandatory-fee completeness are all verified. Otherwise it stays blank, the displayed total is kept as an exact-date public price observation, and the missing evidence is listed.
- Off-date, undated, stale, and other-identity prices are kept separate from March observations.
- Every booking engine check stopped before guest details, reservation, or payment.

## Neighborhood and Canggu association

| Lead | Observed area | Associate with Canggu |
| --- | --- | --- |
| Ametis Villa | Jalan Pantai Batu Bolong, Canggu (`A-01`) | Yes (Batu Bolong) |
| Theanna Villa and Spa Canggu | Jl. Pantai Batu Bolong No. 25A, Canggu (`T-01`) | Yes (Batu Bolong) |
| The Bali Dream Villa Resort Echo Beach Canggu | Official address: Desa Pererenan; Hotels.com files it under Pererenan (`D-01`). Echo Beach distance conflicts (`D-02`) | Yes. Canggu browse region, distinct sub-area **Pererenan** |
| Villa Berawa | Berawa, Tibubeneng, for both identity candidates (`B-01`, `B-02`) | Yes for either candidate. Identity pending |
| Villa M Bali Umalas | Umalas, Kerobokan; operator says Seminyak and the beach are 15 minutes by car; TripAdvisor files it under Kerobokan (`V-01`, `V-02`) | **No.** Researched location Umalas, Kerobokan. Removal from the Canggu shortlist proposed |
| FRii Bali Echo Beach | Jl. Munduk Catu No. 32, about 450 m from Echo Beach (`F-01`) | Yes |
| Eastin Ashta Resort Canggu | Jl. Munduk Catu No. 8, about 200 m from Echo Beach (`E-01`) | Yes |

Recorded decisions (research ledger only; not applied to the catalog or the seed, see `browse_region_decisions` in the JSON):

- **Pererenan** is a distinct sub-area in HELM's Canggu browse region. The Bali Dream is filed there, separate from Batu Bolong, Berawa, and Echo Beach.
- **Villa M Bali Umalas** keeps its seed ID `canggu--villa-m-bali-umalas`. Its researched location is Umalas, Kerobokan, and removal from the Canggu shortlist is proposed. The seed `destination_id` stays `canggu` because the seed is unchanged.
- **Villa Berawa** has two identity candidates, kept separate and both pending. Neither is linked to the seed ID:
  - Candidate A, the Joglo resort: 14 rooms, opened 2012, Gg. Sri Kahyangan, Berawa (`B-02`, `B-04`).
  - Candidate B, the Nova Oasis two-bedroom villa marketed as "Villa Berawa" (`B-09`).
  - Their prices stay with their own candidate (`B-08` for A, `B-09` for B).

Existing HELM identity matches: **pending for all seven leads.** The shared catalog was not checked, and no identity dry run was run in this batch.

## March 12-15 2027, 2 adults: check results

| Lead | Unit and rate plan | Availability | Three-night price shown | Fees and tax | Terms | Comparable total |
| --- | --- | --- | --- | --- | --- | --- |
| Ametis | Premiere Villa (sleeps 2, private pool), `FLEXIBLE`. Also `EXTENDED STAY OFFER - BED & BREAKFAST` IDR 18,878,553 (`A-07`) and Imperial Villa `FLEXIBLE` IDR 23,891,499 (`A-10`) | Plans bookable (`22 results available`) | **IDR 22,398,282** (`A-06`) | Nightly IDR 18,344,211 + Government Tax IDR 2,219,650 + Service Charge IDR 1,834,421. Page banner: rates apply only to signed-in members (`A-08`) | Free cancel until 30 days before arrival; then or no-show, full stay. Full payment 30 days before arrival | **Blank.** Member-rate eligibility unresolved (`A-08`); fee completeness not confirmed at checkout (`A-14`) |
| Theanna | Aine - One Bedroom Private Pool Villa, `Room Only`. Royal Aine Rp 8,173,290; Kirana 2BR Rp 9,197,418 (`T-08`) | Book Now on every plan | **Rp 5,436,936** (3 x Rp 1,812,312) (`T-07`) | 'includes all taxes & fees'; Government Tax 11%, Service Charge 10% listed, amounts not itemized | Non-refundable: 100% chargeable any time; cancel, modify, or no-show charged in full (`T-09`) | **Blank.** Fee amounts not itemized and checkout not reached (`T-15`); party shown as 'Guests 2' only (`T-10`) |
| Bali Dream | 1 Bedroom Private Pool Villa, `Room Only`. 2BR Room Only IDR 9,180,000 (`D-09`) | Selectable; Superior Room unavailable | **IDR 3,996,000** (3 x IDR 1,332,000) (`D-08`) | Booking summary 'Includes taxes + fees' vs engine Policies 'additional 21% service charge and tax' (`D-10`) | Not shown before guest details (`D-11`) | **Blank.** Fee treatment conflicts inside the engine (`D-10`); party shown as '2 guests' only (`D-08`) |
| Villa Berawa | Not identified | Not checked: identity unresolved (`B-L01`) | None; no rate linked (`B-L02`) | Not verified | Not captured | **Blank.** Identity unresolved; official site still unreachable (`B-01`, `B-03`, `B-11`) |
| Villa M Umalas | Not identified | No booking engine (`V-05`, `V-L02`); Trip.com sign-in wall (`V-L03`) | None. Official seasons omit March, so the Low rate is an inference and is excluded (`V-L01`) | Undated table: subject to 15.5% tax and service (`V-04`); Trip.com deposit US$360.06 (`V-L04`) | Not captured | **Blank.** No dated price (`V-10`) |
| FRii (hotel alt.) | FRII POOL VIEW (22 m2, shared pool), `Flexible Breakfast`. Also FRII SUPERIOR `Room Only` IDR 2,217,833 (`F-L01`) | Superior, Pool View, Pool Access available; Family Room not available | **IDR 2,873,923** (`F-L01`) | 'Includes Taxes & Fees', not itemized (`F-L03`) | Flexible Breakfast: free cancellation before Fri, Mar 05 2027; Room Only and Room Breakfast non-refundable | **Blank.** Fee split unknown (`F-L03`) |
| Eastin (hotel alt.) | Deluxe King with 24-Hour Stay, `Kick Off 2027 Room Only` | Selectable | **Rp 3,121,800** (`E-04`) | Rp 2,580,000 + Taxes Rp 541,800 (21%) | 100% prepayment; no modification or cancellation; no-show full stay | **Blank.** Fee completeness not confirmed at checkout (`E-09`); rate text conflicts with stay date (`E-05`) |

All-in ranking: **empty.** No lead has verified mandatory-fee completeness.

### Comparison blockers for each displayed price

Every displayed total is kept as observed. Each comparable total stays blank. The codes are defined in `comparison_blocker_codes` in the JSON.

| Lead | Displayed price | Members-only eligibility | Adult/child split unspecified | Contradictory taxes or fees | Booking window or package unverified | Other |
| --- | --- | --- | --- | --- | --- | --- |
| Ametis | Premiere Villa `FLEXIBLE` IDR 22,398,282 | Yes (`A-08`) | No | No | No | Fees unconfirmed at checkout (`A-14`) |
| Ametis | Premiere Villa `EXTENDED STAY OFFER - BED & BREAKFAST` IDR 18,878,553 | Yes (`A-08`) | No | No | Yes: minimum 3 nights; expired booking windows on the same page (`A-07`, `A-09`) | Fees unconfirmed at checkout |
| Ametis | Imperial Villa `FLEXIBLE` IDR 23,891,499 | Yes (`A-08`) | No | No | No | Breakdown not opened (`A-10`); fees unconfirmed |
| Theanna | Aine `Room Only` Rp 5,436,936 | No | Yes: 'Guests 2' (`T-10`) | No | No | Fee amounts not itemized (`T-15`) |
| Theanna | Royal Aine `Room Only` Rp 8,173,290; Kirana 2BR `Room Only` Rp 9,197,418 | No | Yes (`T-08`, `T-10`) | No | No | Fee amounts not itemized |
| The Bali Dream | 1BR villa `Room Only` IDR 3,996,000 | No | Yes: '2 guests' (`D-08`) | Yes (`D-10`) | No | Terms not shown (`D-11`) |
| The Bali Dream | 2BR villa `Room Only` IDR 9,180,000 | No | Yes | Yes (`D-10`) | No | List price only (`D-09`); terms not shown |
| Eastin | Deluxe King `Kick Off 2027 Room Only` Rp 3,121,800 | No | No: '2 adults' shown | No | Yes: rate text says current-month stay (`E-05`) | Fees unconfirmed at checkout (`E-09`) |
| FRii | FRII POOL VIEW `Flexible Breakfast` IDR 2,873,923; FRII SUPERIOR `Room Only` IDR 2,217,833 | No | No: '2 Adults' shown | No | No | Fee split not itemized (`F-L03`) |

Villa Berawa and Villa M have no displayed price for the target stay. Their off-date, undated, stale, and other-identity prices are marked `excluded_not_target_stay`.

### Acceptance criteria for the next pricing-contract batch

These are the four clearest blockers. Each must hold before any of these observations can produce a comparable total. Full text and fixtures are in `next_pricing_contract_acceptance_criteria` in the JSON.

| ID | Gap | Criterion | Canggu fixture |
| --- | --- | --- | --- |
| AC-1 | G-17 | Record rate eligibility (public, members only, or unknown) with its source text. Anything other than public stays out of comparable totals and ranking | Ametis Premiere `FLEXIBLE` under the signed-in-members banner (`A-06`, `A-08`) |
| AC-2 | G-18 | Store a guest count with adults and children unknown, without assuming 2 adults and 0 children. It cannot satisfy the exact-stay check and never ranks | Theanna 'Guests 2' (`T-10`); The Bali Dream '2 guests' (`D-08`) |
| AC-3 | G-19 | Fee completeness accepts a conflict state that keeps both statements and their sources. A conflict never becomes complete and blocks comparison | The Bali Dream summary vs Policies (`D-10`) |
| AC-4 | G-22 | Record minimum stay, booking window or expiry, stay window, and bundled services. A package or a plan with an unverified window is not comparable with room-only rates | Eastin Kick Off 2027 (`E-05`); Ametis Extended Stay and the expired offer (`A-07`, `A-09`) |

### Exact-date public price observations (live browser checks, 2026-12-18)

- **Ametis** (`S-AMETIS-SYNXIS-MAR12`, `2026-12-18T11:37:38Z`): SynXis search bar `Mar 12 - Mar 15, 2027 2 Adults, 0 Children`. Each plan shows a 3-night total 'Including taxes and fees'. The opened modals itemize nightly rates, Government Tax, and Service Charge, with guarantee and cancel policy. Banner: `The indicated rates below only apply to signed in members`. Stopped before Book Now.
- **Theanna** (`S-THEANNA-WH-MAR12`, `2026-12-18T11:37:59Z`): WebHotelier form `Check-in 12/03/2027`, `Staying for 3 nights`, `Villas 1`, `Guests 2`. The rate grid shows `Stay total in IDR` per plan with `includes all taxes & fees`. Rate details (`S-THEANNA-WH-RATE`) give terms, 2-guest maximum, no children, and tax and service rates. Stopped before Book Now.
- **Bali Dream** (`S-BDREAM-SM-MAR12`, `2026-12-18T11:40:08Z`): SiteMinder header `Fri, 12 Mar -> Mon, 15 Mar`, `1 Room, 2 Guests`. After Select, with no guest details entered, the Booking summary shows `Check-in Fri, 12 Mar 27`, `Check-out Mon, 15 Mar 27`, `1 Bedroom Private Pool Villa Room Only`, `2 guests 3 nights`, `Total IDR 3,996,000`, `Includes taxes + fees`. Stopped before Book.
- **Eastin** (`S-EASTIN-TC-MAR12`, `2026-12-18T11:43:45Z`): TravelClick header `Fri, Mar 12 - Mon, Mar 15`, `1 room | 2 adults`. Rate panel: `Fri, Mar 12, 2027 - Mon, Mar 15, 2027`, `2 adults`, `3 Nights`, `Rp 2,580,000.00`, `Taxes Rp 541,800.00`, `Total Rate Rp 3,121,800.00`. Stopped before Select This Rate.
- **FRii** (`S-FRII-B101-MAR12`, `2026-12-18T11:41:47Z`): book101 shows `Mar 12 - Mar 15`, `2 Adults`, but no room offers. Display currency was EGP although IDR was requested. Superseded by the follow-up below (`F-L02`).

### Follow-up pass for Villa Berawa, Villa M, and FRii (2026-12-18)

Official route first, at most one public alternative, about 90 seconds per property; stopped before guest details, reservation, or payment.

- **Villa Berawa:** the seed entry carries only the name (no URL, address, or coordinates), and the official domain refused connections again (`S-BERAWA-OFF-RECHECK`). Public evidence cannot choose between the two candidates, so no rate was looked up or linked (`B-L01`, `B-L02`). This needs the seed author's decision or shared-catalog access.
- **Villa M Umalas:** the official rates page still has no engine; its season list names no March dates, so the USD 88 Low rate is only an inference and stays out of totals (`V-L01`, `V-L02`). The one alternative, Trip.com, showed the dates and a US$360.06 deposit, then redirected to sign-in before rooms loaded (`V-L03`, `V-L04`). Removal from the Canggu shortlist stays proposed, not applied.
- **FRii** (`S-FRII-B101-LIVE2`): the same book101 search lists rooms once `Display All Room` is clicked (`F-L02`). After switching to IDR: FRII SUPERIOR IDR 2,217,833 to 2,658,163, FRII POOL VIEW IDR 2,420,108 to 2,873,923, FRII POOL ACCESS IDR 2,689,808 to 3,161,603 for 3 nights, 'Includes Taxes & Fees' (`F-L01`). Stopped at the room list.

### Kept separate (not March observations)

- FRii default search for Dec 18-19 2026, 1 night: Superior from EGP 1,322.96, Pool View from EGP 1,500.46, non-refundable (`F-04`).
- Villa M undated USD table by season, subject to 15.5% (`V-04`).
- Villa Berawa agency rate card valid until 31 March 2016 (`B-08`).
- Nova Oasis 'Villa Berawa' $104-$235 per night, a different property (`B-09`).

## Exact unit, private pool, and capacity

- **Ametis Premiere Villa:** private pool per the engine amenity and operator text (`A-04`); sleeps 2 (`A-05`); adults and children 12+ only (`A-02`).
- **Theanna Aine:** private pool 3.5 m x 5.0 m, separate from the shared infinity pool; guests in Oct and Nov 2026 call it completely private (`T-04`). Maximum 2 guests, no children (`T-06`). Size conflicts, 100 vs 116 m2 (`T-05`). Villa count conflicts, 29 vs 35 (`T-02`).
- **Bali Dream 1BR villa:** private pool per the operator (`D-04`). Occupancy conflicts: sleeps 2, 2+1, or 3 (`D-05`). Size conflicts: 110 vs 125 m2 (`D-06`). The 2BR bed configuration conflicts across three sources (`D-07`). The property also has 16 hotel rooms without private pools (`D-03`).
- **Villa Berawa:** the 2BR and 3BR villas have private pools per OTA labels only; the Joglo rooms share a pool (`B-04`, `B-05`). Operator occupancy is pending (`B-12`).
- **Villa M Umalas:** private pool on every named unit (`V-03`); occupancy not stated (`V-06`).
- **FRii and Eastin:** no private-pool units. Both are hotel alternatives (`F-02`, `E-02`).

## Recent recurring complaints

- **Ametis** (`A-11`): mosquitoes from open-air bathrooms (Oct 2026; Oct 2025 rated 5/10), plus creaking floor, lizards, and roof squirrels (Sep 2026). No operator reply captured (`A-13`).
- **Theanna** (`T-12`): noise and privacy across three sources: construction (Oct 2025), sound between open-air villas and overlooking neighbours (Aug 2025 blog), and party hostels nearby (Apr 2026). Oct-Nov 2026 reviews report no outside noise.
- **Bali Dream** (`D-12`, `D-13`): maintenance and cleanliness across four sources (AC, hot water, toilets, mould, ant-spray smell), mostly in hotel rooms, plus food illness in Sep 2025 and Aug 2024.
- **Villa Berawa** (`B-07`): neighbouring construction noise in 2023 reviews and a property notice. No 2025-2026 reviews captured.
- **Villa M Umalas** (`V-07`): mosquitoes, hard beds, and plumbing in two sources (2020 review and an undated summary). One review on the listing belongs to 'Villa Mathis' (`V-08`).
- **FRii** (`F-05`): 2026 soundproofing and noise, stained linen, pests and smell, and an unlockable pool-access door, across three sources.
- **Eastin** (`E-07`): nightclub bass next door until about 2 a.m. on Tuesdays and Fridays (Aug-Oct 2026). GM replies note a roof was added at the club.

## Verdicts

| Lead | Type | Verdict | Main reason |
| --- | --- | --- | --- |
| Ametis Villa | Villa | Keep for further review | Unit, private pool, and capacity supported; itemized exact-date observations; member-rate eligibility unresolved (`A-06`, `A-08`) |
| Theanna Villa and Spa Canggu | Villa | Keep for further review | Private pool with guest corroboration; exact-date stay totals for five villa types; party split and fee itemization missing (`T-04`, `T-07`, `T-10`) |
| The Bali Dream Villa Resort Echo Beach Canggu | Villa (Pererenan) | Pending | Fee conflict; party without adult/child split; terms not shown; capacity and area conflicts; recurring maintenance complaints (`D-08`, `D-10`, `D-12`) |
| Villa Berawa | Villa | Pending | Two identity candidates kept separate and pending; official site down; seed carries only the name; no rate linked (`B-01`, `B-03`, `B-L01`) |
| Villa M Bali Umalas | Villa | Pending; removal from the Canggu shortlist proposed | Researched location Umalas, Kerobokan; no booking engine; no dated public price (`V-01`, `V-05`, `V-L03`); dated, thin reviews (`V-07`) |
| FRii Bali Echo Beach | Hotel alternative | Pending | Exact-date official-engine observation; fee split unknown (`F-L01`, `F-L03`); recurring 2026 cleanliness and noise complaints (`F-05`) |
| Eastin Ashta Resort Canggu | Hotel alternative | Pending | Exact-date observation, non-refundable; recurring nightclub noise (`E-04`, `E-07`) |

Reject: none. All seven leads still need research. Six remain on the Canggu shortlist; Villa M is proposed for removal.

## Uluwatu workflow transfer

Transferred cleanly:

- Ledger shape (sources, claims with status and pending reason, `march_2027_checks`, leads, contract gaps) and the validator checks.
- The rule that keeps a displayed total as an exact-date public price observation while leaving the comparable total blank.
- Separating off-date, undated, and other-identity prices.
- Recording rate-plan terms tied to the engine and rate plan.
- Stopping at the booking summary before guest details.

Needed changes for Canggu:

- Booking engines differ: SynXis, WebHotelier, SiteMinder, TravelClick, and book101, versus RMS in Uluwatu. Each shows dates, party, and totals in a different place. TravelClick renders rates inside shadow DOM, and book101 ignored date parameters until a different parameter set was used.
- Units are room types (Premiere Villa, Aine), not named physical units as on the USV RMS page.
- A neighborhood check was added because seed `destination_id` is not reliable (Villa M, Bali Dream).
- An identity-candidate check was added because one seed name maps to two properties (Villa Berawa).
- Fee-completeness states needed more nuance: itemized but unconfirmed (Ametis, Eastin), stated but not itemized (Theanna), and contradictory (Bali Dream).

## New contract gaps

Full text is in the JSON (`contract_gaps`). These extend the Uluwatu gaps G-01 to G-16 and are checked against the research-only `PublicRateObservation` type added in `4d8c61d`.

| ID | Gap | Blocks comparison |
| --- | --- | --- |
| G-17 | No rate-eligibility field (member-only vs public) | Yes |
| G-18 | Party without an adult/child split cannot meet the exact-stay check | Yes |
| G-19 | Fee completeness has no `conflict` state | Yes |
| G-20 | No destination or sub-area verification state | No |
| G-21 | No identity-candidate set or review-attribution state | Yes |
| G-22 | No minimum-stay, booking-window, or package fields on the rate plan | Yes |
| G-23 | No reference (struck-through) price or discount field | No |
| G-24 | Display currency vs property currency not recorded | No |

Uluwatu gaps seen again: G-11 (area), G-12 (occupancy), G-15 (surroundings: nightclub, construction), G-16 (source conflicts). See `uluwatu_gaps_reobserved` in the JSON.

## Pending (not recovered)

These claims stay in the ledger with a reason. They are not used in comparison.

- Ametis: fee completeness at checkout (`A-14`), operator reply (`A-13`).
- Theanna: fee completeness (`T-15`), operator reply (`T-14`).
- Bali Dream: rate terms (`D-11`), operator reply (`D-15`).
- Villa Berawa: identity (`B-L01`), March price (`B-11`), operator occupancy (`B-12`).
- Villa M Umalas: occupancy (`V-06`), March price (`V-10`, `V-L03`), March season (`V-L01`), operator reply (`V-11`).
- FRii: fee split for the March observation (`F-L03`), operator reply (`F-08`).
- Eastin: fee completeness at checkout (`E-09`).

## Not done

- No SerpApi calls, no database writes, no shared catalog check, no publication, no UI or traveler changes, no code changes, no push or PR. The browse-region, sub-area, shortlist, and identity decisions are recorded in this research ledger only and are not applied to the catalog or the seed.
- No guest details, reservation, or payment on any engine. No supplier-confirmed quote. Every price here is a public observation.
- OTA dated prices were not retrieved for Villa Berawa (identity unresolved) or Villa M (Trip.com sign-in wall; no other OTA tried).
