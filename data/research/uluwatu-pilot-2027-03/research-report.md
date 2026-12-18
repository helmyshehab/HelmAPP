# Uluwatu research pilot: villas and hotel alternatives (batch 2)

Status: research only. Not publishable. No database writes, no shared catalog access, no live SerpApi, no publication, no UI or traveler changes, no code changes, no push.
Seed: `data/research/helm_expansion_seed_v2.json`. SHA-256 `17042FB8DBC18F3E9C519B93DA1E7657C680FE530E06D5F0B34AD6EEEA2E49AE`, unchanged (checked 2026-12-18).
Checked: 2026-12-18. Machine-readable ledger: `proposed-normalized-records.json` (49 sources, 118 claims, 16 contract gaps). Claim IDs below (for example `U-07`) refer to that file.

## Target and rules

- Stay: check-in 2027-03-12, check-out 2027-03-15 (3 nights), 2 adults, 0 children.
- A comparable total is filled only when dates, unit, availability, and fee treatment are all verified. Otherwise it stays blank and the missing evidence is listed.
- Off-date rates, undated rates, and market aggregates are kept separate from comparable totals.

## What changed in this batch

1. **Karma pool conflict withdrawn.** The earlier "exact-unit conflict" was wrong. The reviews that mention no private pool describe Mentari apartments (`K-06`, `K-07`). The 2BR Garden View Pool Villa is a different product. Its private pool is an operator claim (`K-02`) and has not been contradicted. The real Karma concerns are food-illness and heat reports, with no operator reply captured (`K-09`, `K-11`, `K-12`).
2. **Alila tile complaint re-scoped.** The loose-tile report concerns the shared pool area, not the private villa pool (`A-13`, `A-14`). The 2BR cliff villa's pool is still an operator and supplier claim (`A-02`).
3. **Alila Soulful price corrected.** $1,200 is the 1-bedroom double villa (94 m2). The 2-bedroom cliff villa is $2,400 (`A-08`, `A-07`).
4. **Alila source URLs recovered.** Hyatt room page `rooms/2BDV`, Kuoni, Smith, PrivateUpgrades, Fermata, and Go Asia are now cited (`A-01` to `A-12`).
5. **Karma and USV unit-page URLs recovered.** Karma official page `karmagroup.com/find-destination/karma-resorts/karma-kandara/` (`S-KARMA-OFF`) and USV Cliff Front 1 `uluwatusurfvillas.com/clifffront1/` (`S-USV-CF1`).
6. **USV cancellation recovered.** Official terms: 50% non-refundable deposit more than 1 month before arrival, balance auto-charged 30 days before check-in, all payments non-refundable (`U-13`). The RMS penalty schedule is still pending (`U-14`).
7. **PinkCoco address conflict removed.** The official contact page gives Jalan Melasti Labuan Sait, Padang-Padang Beach, Pecatu (`P-01`). The Sanur address belongs to PinkHotels head office and a separate property.
8. **Mahi Mahi payment conflict is inside one source.** Planet of Hotels says both "Only cash" and "Payment before arrival by bank transfer is required" (`M-06`).
9. **USV pool list corrected.** Cliff Front 6 Karang's 22 m infinity pool is private to that 5-bedroom house, not "shared with the house" (`U-04`).
10. **USV March totals recovered** from the RMS booking engine (see below).

## March 12-15 2027, 2 adults: check results

| Lead | Unit or room | Availability shown | Three-night price | Fees and tax | Cancellation | Comparable total |
| --- | --- | --- | --- | --- | --- | --- |
| USV | Cliff Front 1 - Meru (3BR, sleeps 6, `Villa Only`). Also verified: Ocean View 5 - Nila (`$2,722.50`), Jungle View 27 - Manis (`$2,268.75`). 31 units priced in total | "Only 1 left" (`31 Available`); 7 sold out | `$3,357.75 USD` (`$2,775.00` Room Subtotal + `$582.75` Tax & Service, 21%) | 21% Tax & Service included in Rate Total (`Additional rates and fees may apply`). Events PDF lists 5% card/PayPal fee and IDR 4,000,000 deposit (events only) | RMS modal: *"If Reservation cancelled less than 30 days prior to arrival payments are non-refundable"*. Amendment, no-show, deposit, and balance schedule pending pre-checkout (general website Terms & Conditions: all payments non-refundable, 50% deposit >1 month ahead, balance auto-charged 30 days prior) | **Blank.** Mandatory-fee completeness is unknown (`Additional rates and fees may apply`), so no all-in total and no all-in ranking. The three totals are exact-date public price observations (`U-07`), checked `2026-12-18T11:05:18Z`: search bar and Meru Cart summary show `Fri, Mar 12, 2027` to `Mon, Mar 15, 2027`, `3 Nights`, `2` Adults, `0` Children, `0` Infants |
| Hideaway | Not identified | Room types listed; no availability or price for target dates | None | Extra-bed charge conflicts (Rp 847,000 Booking vs IDR 950,000 Trip.com per night). Deposit IDR 1,000,000 refundable | Not captured | **Blank.** No dated price (`H-08`) |
| Mahi Mahi | Not identified | Room lists only | None | Payment method conflicts (`M-06`) | Not captured | **Blank** (`M-14`) |
| Radisson | Not identified. TravelDeals rows do not name a room | Per-night "Recorded price" rows, refundable | None. Per-night rows: 12-13 Mar $126; 13-14 Mar $129; 14-15 Mar $152 (sum $407, **not a stay quote**) | Deposit IDR 1,000,000 per night (Trip.com) | Per-night rows refundable | **Blank** (`R-18`) |
| PinkCoco | Not identified | Room lists only | None | Cash only; extra bed Rp 850,000 per adult per night | Not captured | **Blank** (`P-14`) |

USV date check: the same engine returns "Sold out" for every unit on 10-13 May 2027 and 20-23 Mar 2027 (`U-08`). The dates change availability, so the March result is date-specific. The price for those dates is still unverified, because no priced page exists for the control dates.

Editorial coincidence (`U-09`): the CF1 March average ($1,119.25 per night incl. 21% tax and service) equals Swellhaus's May figure ($925 + 21%). Whether the rate is flat across dates is not verified.

### USV private-pool candidates for 12-15 Mar (3 nights, 2 adults, 0 children — exact-date public price observations)

Live browser check (`2026-12-18T11:05:18Z`, `S-USV-RMS-MAR12`): `https://bookings12.rmscloud.com/Rates/Index/14236/173/?A=2027-03-12&Ad=2&D=2027-03-15` redirected to `https://ibe12.rmscloud.com/14236/173?A=03/12/2027&D=03/15/2027&Ad=2&execute=true`. The search bar displayed `Dates (3 nights) Mar 12th 27 -> Mar 15th 27`, `2 Guests` (`Adults 2`, `Children 0`, `Infants 0`), and `31 Available`. Each `Rate Breakdown` modal displayed `Rate: Villa Only`, `12 Mar to 15 Mar`, Room Subtotal, `Tax & Service` (21%), and `Rate Total` in USD (`Additional rates and fees may apply`). The Meru Cart / Booking Summary drawer displayed `Check-in Fri, Mar 12, 2027`, `Check-out Mon, Mar 15, 2027`, `3 Nights`, `Adults 2`, `Children 0`, `Infants 0`, `Rates (Total) USD $2,775.00`, `Tax $582.75`, `Total USD $3,357.75`. Stopped before `Check out`.

| Unit | Beds | Guests | Pool stated | Total (USD) | Per night |
| --- | --- | --- | --- | --- | --- |
| Cliff Front 1 - Meru | 3BR | 6 | Private pool (official ~24 m2) | 3,357.75 | 1,119.25 |
| Cliff Front 6 - Karang Suite 2 | 1BR | 2 | Private 4 m pool | 3,085.50 | 1,028.50 |
| Ocean View 1 - Arunika | 3BR | 6 | Private pool | 2,994.75 | 998.25 |
| Ocean View 2 - Teja | 3BR | 6 | Private pool | 2,994.75 | 998.25 |
| Ocean View 6 - Surata | 2BR | 4 | Private pool | 2,541.00 | 847.00 |
| Ocean View 5 - Nila | 2BR | 4 | Private plunge pool (official) | 2,722.50 | 907.50 |
| Jungle View 27 - Manis | 2BR | 4 | Private plunge pool | 2,268.75 | 756.25 |
| Jungle View 2 - Lembayung | 2BR | 4 | Private pool | 1,905.75 | 635.25 |

The other 23 priced units and the full list are in the JSON (`priced_units`). Jungle View 1 Aranya has no private pool (shared Mana pool access, `U-05`). Units with "pool present, exclusivity not stated" are not treated as private (`U-06`).

## Verdicts

| Lead | Type | Verdict | Main reason |
| --- | --- | --- | --- |
| Alila Villas Uluwatu | Villa | Pending | 2BR cliff villa identity and private 22 m pool are supported (`A-01`, `A-02`). Area and occupancy conflict (`A-04`, `A-05`). Undated prices only. No March price. |
| Karma Kandara | Villa | Pending | Private pool for the 2BR Garden View Pool Villa is an operator claim (`K-02`). Food-illness and heat reports, no operator reply captured (`K-09`, `K-11`, `K-12`). No occupancy, no March price (`K-04`, `K-15`). |
| Hideaway Villas Bali Uluwatu | Villa | Keep for further review | Six unit types with sizes and pool dimensions; private pool per villa is supported (`H-01` to `H-05`). Pest complaints corroborated across three sources, with a manager reply (`H-14` to `H-16`). Undated rates conflict internally. No March price. |
| Uluwatu Surf Villas | Villa | Keep for further review | Strongest comparable candidate: live browser check verified `Fri, Mar 12, 2027` to `Mon, Mar 15, 2027`, 2 adults, 0 children, and exact-date public price observations for Meru (`$3,357.75`), Nila (`$2,722.50`), and Manis (`$2,268.75`) incl. 21% Tax & Service (`U-07`, `U-10`, `U-19`). RMS modal states <30-day non-refundable; amendment, no-show, deposit, and balance schedule pending pre-checkout (`U-13`, `U-14`). |
| Mahi Mahi Villa & Suites | Villa | Keep for further review | 1BR private-pool room supported across sources (`M-01`, `M-02`). Payment and star-class conflicts. Prices are aggregates or snippets. No March price. |
| Radisson Blu Resort & Villas, Bali Uluwatu | Hotel alternative | Pending | No three-night stay price for March. Pool privacy unknown (`R-02`). Bedding and villa cleanliness complaints; main-pool closure in Nov 2026 (`R-11`, `R-12`). |
| PinkCoco Uluwatu ALL-IN | Hotel alternative | Pending | No private pool (`P-02`). ALL-IN inclusions confirmed at room level (`P-03`). No March price. Off-target Jan 2027 totals only. |

Reject: none. Pending means an evidence gap remains open.

## Complaints: apartment vs villa, corroboration, operator response

- **Karma apartment reviews** (`K-06`, `K-07`): Karma guest reviewer A (Sept 2026 stay, apartment room) and Karma guest reviewer B (Sept 2026, Mentari apartments, no private pool; snippet cut off at "didn't have a pr"). Apartment-specific.
- **Karma villa or suite review** (`K-08`): Karma guest reviewer C (Aug 2026 stay), "Deluxe Suite with our own private pool". Unit type not confirmed as the 2BR Garden View Pool Villa.
- **Karma food-illness and heat** (`K-09`, `K-11`): Karma guest reviewer A reports property-wide food-poisoning and a heat-exhaustion incident. Corroboration (Long Weekend Apr 2026, Trip.com Aug 2026) has no recovered URL (`K-10`, pending). No operator reply captured (`K-12`).
- **Alila tiles** (`A-13`, `A-14`): Hyatt review (Sept 2026, repeated on TripAdvisor by the same guest reviewer) and Nonstop Dan (about 20% of the main infinity pool). Scope: shared pool. Hyatt GM reply dated Oct 5 2026, text not captured (`A-15`).
- **Hideaway pests** (`H-14` to `H-16`): unit-attributed reports on 1BR types (ants, bugs in pool, snails and worms at pool edge, mould). Corroborated by Skyscanner themes (`H-15`). Resort manager reply on insects and pest control (`H-16`). No 2BR complaint found.
- **Radisson** (`R-11`, `R-12`, `R-13`): main-pool closure (Nov 2026) and villa-pool status are supported only partly. Trip.com supports "villa pools are now open" and the Nov 2026 bedding complaint. The Oct 2026 GM reply has no captured URL. Single-source items marked pending (`R-13`, `R-14`).
- **Mahi Mahi** (`M-11`): loft ladder safety (Sept 2025), Bingin beach stairs (May 2026), pool lights (Trip.com, undated). No corroboration, no operator reply captured.
- **PinkCoco** (`P-12`): AC and in-room safe (Nov 2026), value (Aug 2026), one AI-summary mention of a stuffy or mouldy room (weak).
- **USV**: no corroborated serious complaint in captured text. Older 2023 reviews on floors and hair are pending a URL (`U-18`).

## Contract gaps (HELM expansion V2)

Ordered by impact on reliable comparison. Full text and examples are in the JSON (`contract_gaps`).

| ID | Gap | Existing field or validator | Blocks comparison |
| --- | --- | --- | --- |
| G-01 | Stay dates and observation date are not on the rate row | `unitRateInputSchema` `effectiveFrom`/`effectiveUntil`; `verifiedAt` required only for `supplier_confirmed` | Yes |
| G-02 | `comparable` ignores date confidence; unprinted dates would pass | `priceStayOption`: `comparable = eligible && priced && taxStatus === 'included'` | Yes |
| G-03 | Cancellation and refund terms have no field | None | Yes |
| G-04 | No optional-extra or refundable-deposit component; extra bed and deposits would be mis-totalled | `unitPriceComponent`: base, cleaning_fee, mandatory_fee | Yes |
| G-05 | Tax is a flag only; no amount or rate to audit the 21% split | `taxInclusion` | No |
| G-06 | Rate-plan inclusions (breakfast, ALL-IN) sit on the unit | `included_services` on unit evidence only | Yes |
| G-07 | Availability has no stay-date key or unit count | `offerAvailability`; `AvailabilityStatus` input | Yes |
| G-08 | Monthly lowest, median, and typical figures have no aggregate type | `rate_origin` estimate with `sampled_estimate`/`modelled_estimate` | Yes |
| G-09 | Property-level "from" prices can be stored as unit prices | `partyBasis`, `occupancyCode` (no price_scope) | Yes |
| G-10 | Pool present but exclusivity unstated has no state | `pool_access` enum; DB check also allows `unknown` | No |
| G-11 | Area and pool length are not structured | `claimFields` has no area or pool size | No |
| G-12 | Occupancy conflicts have no winning rule | `claimFields.occupancy`; `evidenceState` | Yes |
| G-13 | Child and extra-bed policy has no property field | `partyBasis`; free-text `occupancyCode` | No |
| G-14 | Payment method and prepayment have no field | None | No |
| G-15 | Facility status (pool closure, construction) and accessibility have no evidence type | 7 `claimFields` keys; none covers these | No |
| G-16 | Source conflicts are not recorded | `sourceEvidence` (jsonb, not validated) | No |

Note on G-02: today, research rows would be `comparable` with `priceKind` estimate and no `reservable` flag. That is the wrong result for the USV March totals. The fix is a date-verification state, not a change to the comparable formula in this batch.

## Corrections already applied in this batch

- Karma apartment/villa conflict withdrawn and reframed (`K-06` to `K-08`).
- Alila tile complaint re-scoped to the shared pool (`A-13`).
- Alila Soulful $1,200 relabelled as 1-bedroom (`A-08`).
- Alila unit sizes and pool lengths now show conflicts instead of one value (`A-03`, `A-04`).
- PinkCoco Sanur address claim removed (`P-01`).
- USV Cliff Front 6 pool exclusivity corrected (`U-04`).
- Radisson TravelDeals observations kept as separate per-night rows; $407 is labelled a non-quote.
- Mahi Mahi 4-star vs 3-star conflict recorded (`M-07`).
- Hideaway rating counts updated (Booking 8.3/445; Agoda 8.1/1,486; Skyscanner 4.1/1,573; Trip.com 8.6/89–90; Brek 8.4/161).

## Pending (not recovered)

These claims stay in the ledger with a reason. They are not used in comparison.

- Karma: occupancy (`K-04`), Long Weekend and Trip.com corroboration (`K-10`), Google and Booking network ratings (`K-14`), operator reply (`K-12`), March price (`K-15`).
- Alila: operator reply text (`A-15`), HonestHotels mould report (`A-17`), March price (`A-18`).
- Hideaway: TripAdvisor 4.6 (`H-18`), March price (`H-19`).
- USV: RMS penalty schedule (`U-14`), events-only deposit applicability (`U-12`), older Balisama, Ultimate Bali, and Trioffe figures (`U-17`), older ratings and reviews (`U-18`), pool exclusivity for 17 units (`U-06`).
- Mahi Mahi: MakeMyTrip and Balitophotels prices, TripAdvisor range (`M-09`, `M-10`), March price (`M-14`).
- Radisson: official 2BR pool-villa size (`R-03`), pool privacy (`R-02`), KAYAK, HotelsCombined, Expedia UK, MakeMyTrip (`R-10`), complaint review URLs (`R-13`, `R-14`), March price (`R-18`).
- PinkCoco: Expedia Korea, KKday, MakeMyTrip prices (`P-10`), March price (`P-14`).

## Not done

- No SerpApi calls, no database writes, no shared catalog check, no publication, no UI or traveler changes, no code changes, no push.
- No supplier-confirmed quote obtained. Every price here is a public observation.
- Hotels.com (id and au) and Expedia.com returned HTTP 429 and were not retried.
