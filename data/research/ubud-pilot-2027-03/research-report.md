# Ubud pilot research report (March 2027)

Status: research only. Not publishable. No database writes, no catalog changes, no seed changes, no bookings.

Seed: `data/research/helm_expansion_seed_v2.json`, SHA-256 `17042FB8DBC18F3E9C519B93DA1E7657C680FE530E06D5F0B34AD6EEEA2E49AE`, unmodified.
Template: `data/research/canggu-pilot-2027-03/proposed-normalized-records.json`.
Ledger: `proposed-normalized-records.json`. Live-check handoff: `live-check-handoff.json`.

## Target and rules

- Stay: check-in 2027-03-12, check-out 2027-03-15 (3 nights), 2 adults, 0 children.
- Seven Ubud leads from the seed: five villa leads and two hotel alternatives (Alaya Resort Ubud, Adiwana Bisma).
- First pass: public web research (search and server-side page fetch). Follow-up on 2026-12-18: live browser checks on each official engine, signed out. No guest details, no reservations, no payments.
- A comparable total stays blank unless dates, party, unit, availability, public access, booking terms, and mandatory fees are all verified. Off-date, undated, "from", and aggregate prices are kept separate.
- Reviewer names are replaced by date and rating; operator replies are kept separate from guest reports.

Destination calendar: Nyepi 2027 is Monday 8 March. The airport is expected to close from 06:00 on 8 March to 06:00 on 9 March, and hotels allow no check-in or check-out that day. The target stay (12-15 March) is clear of it (`HG-17`).

## Neighborhood and Ubud association

| Lead | Observed area | Associate with Ubud |
|---|---|---|
| Hanging Gardens of Bali | Desa Buahan, Payangan; 30-50 min to central Ubud | Yes, sub-area Payangan (`HG-01`, `HG-02`) |
| Komaneka at Tanggayuda | Br. Tanggayuda, Kedewatan; about 15 min | Yes (`KT-01`); one aggregator says Abiansemal (`KT-02`) |
| The Samaya Ubud | Banjar Baung, Desa Sayan | Yes (`SU-01`) |
| Adiwana Dara Ayu Villas | Buahan Kaja, Payangan; 30-45 min | Yes, sub-area Payangan (`DA-01`, `DA-02`) |
| Ubud Padi Villas | Br. Lungsiakan, Kedewatan | Yes (`UP-01`); address conflict (`UP-02`) |
| Alaya Resort Ubud | Jl. Hanoman, central Ubud | Yes (`AL-01`); distance conflict (`AL-02`) |
| Adiwana Bisma | Jl. Bisma, central Ubud | Yes (`AB-01`) |

Recorded decisions (not applied):

- Payangan is recorded as a distinct sub-area of the Ubud browse region, following the Pererenan precedent from Canggu. It holds Hanging Gardens and Dara Ayu.
- Sayan and Kedewatan stay in Ubud without a sub-area; they are 10-20 minutes from the centre.
- No shortlist changes.

## March 12-15 2027 check results

All seven leads have an exact-date public price observation from a live browser session. The Samaya Ubud was priced in a follow-up through the operator's Ubud page, after the first route opened the Seminyak property (`SU-L01`, `SU-L03`). Komaneka and Alaya were followed to the extras step, before guest details, to check for mandatory charges (`KT-L06`, `AL-L06`). The results are in the live-check section below. All-in ranking: **empty.** Comparable total: blank for every lead.

The first pass had server-fetch observations for Dara Ayu and Bisma only (`DA-08`, `DA-09`, `AB-04`, `AB-05`). Those pages applied the URL dates and party but did not print them (`DA-10`). The live session showed both in the engine controls (`DA-L01`, `AB-L01`), and the same totals. The server-fetch captures remain in the ledger as prior sources.

<!-- live-checks:start -->
## Live browser checks (12-15 March 2027, 2 adults, 0 children)

Captured in a signed-out browser session on the public engine. These rows replace the earlier server-fetch and pending March entries; the earlier captures remain in the ledger as prior sources. Every displayed total is a public observation; the comparable total stays blank for every row. The session stopped at the rate list or rate details, before guest details.

| Property | Unit | Rate plan | Displayed 3-night total | Taxes, service, fees | Access | Cancellation or restriction | Comparable total | Claims |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ubud Padi Villas | 1BR Private Pool Villa, Valley View | Escape Saver (flash sale) | IDR 4,785,840 | Incl. taxes & fees, not itemized | Public, signed out | Free before 5 Mar 2027 13:00 hotel time; 7-day wording conflicts | blank | `UP-L03`, `UP-L04`, `UP-L06` |
| Ubud Padi Villas | 1BR Private Pool Villa, Valley View | Stay Min. 3 Nights (meal bundled) | IDR 4,222,800 | Incl. taxes & fees, not itemized | Public package | Non-refundable | blank | `UP-L05` |
| Ubud Padi Villas | 1BR Private Pool Villa, Valley View | Book Early and Save More | IDR 4,504,320 | Incl. taxes & fees, not itemized | Public | Free before 26 Feb 2027 | blank | `UP-L05` |
| Ubud Padi Villas | 1BR Private Pool Villa, Rice Field View | Escape Saver (flash sale) | IDR 5,771,160 | Incl. taxes & fees, not itemized | Public, signed out | Free before 5 Mar 2027 | blank | `UP-L02` |
| Adiwana Dara Ayu Villas | 1BR Private Pool Villa | Dara Offer (Flexible 5 Days) | IDR 6,864,750 | Incl. tax & service, not itemized | Public; member figure IDR 6,521,513 shown | 1-night deposit non-refundable; 5-day 1-night charge | blank | `DA-L01`, `DA-L02`, `DA-L03`, `DA-L04` |
| Adiwana Dara Ayu Villas | 1BR Private Pool Villa | Advance Purchase | IDR 6,864,750 | Incl. tax & service, not itemized | Public; member figure shown | Non Refundable | blank | `DA-L03`, `DA-L05` |
| Adiwana Dara Ayu Villas | 1BR Duplex Pool Villa | Dara Offer | IDR 8,019,000 | Incl. tax & service, not itemized | Public; member figure IDR 7,618,050 | Flexible 5 Days | blank | `DA-L03`, `DA-L05` |
| Adiwana Dara Ayu Villas | 2BR Pool Villa (4 Pax) | Dara Offer | IDR 11,070,000 | Incl. tax & service, not itemized | Public; member figure IDR 10,516,500 | Flexible 5 Days | blank | `DA-L03`, `DA-L05` |
| Adiwana Bisma | Grand Deluxe (hotel room) | Stay Longer Save More | IDR 10,234,350 | Incl. tax & service; 'Nett Rate, no hidden fees' | Public; member figure IDR 9,722,633 shown | Free until 7 days; penalty wording conflicts | blank | `AB-L01`, `AB-L02`, `AB-L03`, `AB-L04`, `AB-L05` |
| Adiwana Bisma | Grand Deluxe (hotel room) | Your Time to Escape | IDR 9,875,250 | Incl. tax & service, not itemized | Public; member figure IDR 9,381,488 shown | Non-refundable, full prepayment | blank | `AB-L02`, `AB-L04` |
| Hanging Gardens of Bali | Riverside Pool Villa (1BR, private pool) | Early Escape Privilege | IDR 46,080,019 | Room IDR 38,082,660 + 'GST' 4,189,093 + 'VAT' 3,808,266 | Public, signed out; window unverified | Free until 14 days before arrival | blank | `HG-L01`, `HG-L02`, `HG-L03`, `HG-L05`, `HG-L06` |
| Hanging Gardens of Bali | Two Bedroom Pool Villa (2BR, private pool) | Early Escape Privilege | IDR 95,616,015 | Room IDR 79,021,500 + 'GST' 8,692,365 + 'VAT' 7,902,150 | Public, signed out; window unverified | Free until 14 days before arrival | blank | `HG-L02`, `HG-L04`, `HG-L07` |
| Komaneka at Tanggayuda | Valley Pool Villa | More Flexible (Deal of the Day) | IDR 24,093,300 | Incl. tax IDR 2,190,300 + service IDR 1,991,181.82 | Public; GETMORE promo not applied | Free before 26 Feb 2027 00:00 UTC+08:00 | blank | `KT-L01`, `KT-L02`, `KT-L03`, `KT-L04`, `KT-L06` |
| Komaneka at Tanggayuda | Valley Pool Villa | Special Early Bird Offer | IDR 22,350,000 | Incl. taxes & fees IDR 3,878,925.62 | Public | Non-cancellable, pay now | blank | `KT-L04` |
| Komaneka at Tanggayuda | Courtyard Pool Villa | More Flexible | IDR 21,829,500 | Incl. taxes & fees IDR 3,788,590.91 | Public | Cancellable (detail not opened) | blank | `KT-L05` |
| Komaneka at Tanggayuda | Bale Daja | More Flexible | IDR 58,212,000 | Incl. taxes & fees IDR 10,102,909.09 | Public | Cancellable (detail not opened) | blank | `KT-L05` |
| Alaya Resort Ubud | Deluxe Room (hotel room) | Promotion Rates - Room Only | IDR 9,868,650 | Shown excl.: IDR 8,155,909.09 + taxes & fees 1,712,740.91 | Public promotion; window not shown | Free before 9 Mar 2027 23:59 WIB (timezone conflict) | blank | `AL-L01`, `AL-L02`, `AL-L03`, `AL-L04` |
| Alaya Resort Ubud | Deluxe Room (hotel room) | Ubud Escape - Room Only | IDR 8,182,008 | Shown excl.: IDR 6,761,990.08 + 1,420,017.92 | Public promotion | Non-cancellable, pay now | blank | `AL-L04`, `AL-L05`, `AL-L06` |
| The Samaya Ubud | Ayung Villa (1BR, private pool) | Best Available Rate (cancellable) | IDR 39,900,000 | Incl. VAT IDR 3,627,272.73 + service IDR 3,297,520.66 | Public engine; repeater-guest wording conflicts | Free before 26 Feb 2027 14:00 WIB (timezone conflict); 50% deposit | blank | `SU-L03`, `SU-L04`, `SU-L05`, `SU-L06`, `SU-L07` |
| The Samaya Ubud | Ayung Villa (1BR, private pool) | Best Available Rate, Deal of the Day | IDR 19,551,000 | Incl. taxes & fees IDR 3,393,148.76 | Public deal bundle | Non-cancellable, pay now | blank | `SU-L05` |
| The Samaya Ubud | Two Bedroom Villa | Best Available Rate (cancellable) | IDR 64,800,000 | Incl. taxes & fees IDR 11,246,280.99 | Public engine | Cancellable (detail not opened) | blank | `SU-L05` |

- **Ubud Padi Villas** (2026-12-18T13:53:00Z, `S-UP-LIVE-MAR12`): Dates and 2 adults printed after using the date picker; two 1BR private-pool villa types only (`UP-L01`, `UP-L02`). Nightly arithmetic matches (`UP-L03`). No fee split (`UP-L04`), flash-sale and package eligibility (`UP-L05`), and ambiguous cancellation wording (`UP-L06`) keep the comparable total blank.
- **Adiwana Dara Ayu Villas** (2026-12-18T14:36:00Z, `S-DA-LIVE-MAR12`): Live controls confirm the dates and Adult 2 / Child 0 (`DA-L01`), so the server-fetch blocker `dates_and_party_not_echoed` no longer applies. Nightly arithmetic matches (`DA-L02`). The member figure (`DA-L03`), conflicting deposit wording (`DA-L04`), unitemized fees (`DA-L05`), and the adults-only capacity conflict (`DA-L06`) remain.
- **Adiwana Bisma** (2026-12-18T14:40:00Z, `S-AB-LIVE-MAR12`): Live controls confirm the dates and Adult 2 / Child 0 (`AB-L01`); arithmetic matches (`AB-L02`). The refundable plan states a net rate with no hidden fees (`AB-L03`), but the member figure (`AB-L04`) and the conflicting penalty wording (`AB-L05`) keep the comparable total blank. The server-fetch label 'Free cancellation 7 Days' belongs to the plan named 'Stay Longer Save More'.
- **Hanging Gardens of Bali** (2026-12-18T14:47:00Z, `S-HG-LIVE-SYNXIS`): The room engine is SynXis, reached from the official reserve form, not the hybridbooking spa shop listed in the handoff. Dates and party displayed (`HG-L01`), private pool listed per unit (`HG-L02`), and itemized arithmetic matches (`HG-L03`, `HG-L04`). The plan window (`HG-L06`) and the unusual tax labels (`HG-L07`) keep the comparable total blank. Locality remains Payangan; the Ubud browse-region association is recorded separately.
- **Komaneka at Tanggayuda** (2026-12-18T14:39:00Z, `S-KT-LIVE-DEDGE`): The direct engine is D-EDGE, found through the operator's booking form; the handoff had no engine URL. Header shows the dates and 2 adults (`KT-L01`), the itemized breakdown matches (`KT-L02`), and the cancellation deadline carries an explicit UTC+08:00 timezone (`KT-L03`). Follow-up: the extras-step cart summary repeats the total as three nights of IDR 8,031,100 with tax and service included and adds no mandatory charge (`KT-L06`). Deal and promo eligibility (`KT-L04`) and unopened unit details (`KT-L05`) keep the comparable total blank.
- **The Samaya Ubud** (2026-12-18T14:41:00Z, `S-SU-LIVE-DEDGE`): First attempt, superseded by the follow-up below. The brand engine route opened The Samaya Seminyak Bali (`SU-L01`); that capture is recorded in the Seminyak ledger.
- **Alaya Resort Ubud** (2026-12-18T14:44:00Z, `S-AL-LIVE-DEDGE`): The direct engine is D-EDGE (`AL-L01`); the handoff had no engine URL. The headline price excludes 21% taxes and fees; the totals in this table add the displayed excluded amount (`AL-L02`). A WIB deadline in a WITA destination and a second, 3-day cancellation paragraph (`AL-L03`), plus the promotion window (`AL-L04`), keep the comparable total blank. Hotel room, no private pool (`AL-L05`). Follow-up: the extras-step cart summary splits the excluded amount into service IDR 676,199.01 and VAT IDR 743,818.91, adds no mandatory extra, and keeps its own total at the pre-tax figure (`AL-L06`).
- **The Samaya Ubud** (2026-12-18T15:10:00Z, `S-SU-LIVE-DEDGE-UBUD`): Follow-up route from the operator's Ubud page reached the Ubud property (`SU-L02`, `SU-L03`): name, Desa Sayan address, dates and 2 adults all shown (`SU-L04`). The cancellable Ayung Villa rate is fully itemized (`SU-L05`). A WIB deadline (`SU-L06`) and repeater-guest wording in the plan terms (`SU-L07`) keep the comparable total blank. The first attempt (`SU-L01`) had opened the Seminyak property.
<!-- live-checks:end -->

## Comparison blockers

| Blocker | Leads | Claim |
|---|---|---|
| `mandatory_fee_completeness_unknown` | All seven priced leads (guest-details and payment steps not reached). Komaneka and Alaya showed no mandatory extra through the extras step; Alaya's cart total leaves out service and VAT | `UP-L04`, `DA-L05`, `AB-08`, `HG-L06`, `KT-L06`, `AL-L06`, `SU-L05` |
| `members_only_eligibility_unresolved` | Dara Ayu, Bisma (member figure beside each total); Samaya (repeater-guest wording in the plan terms) | `DA-L03`, `AB-L04`, `SU-L07` |
| `booking_window_or_package_restrictions_unverified` | Ubud Padi, Hanging Gardens, Komaneka, Alaya | `UP-L05`, `HG-L06`, `KT-L04`, `AL-L04` |
| Conflicting or ambiguous cancellation terms | Ubud Padi, Dara Ayu, Bisma, Alaya, Samaya (WIB deadline for a WITA property) | `UP-L06`, `DA-L04`, `AB-L05`, `AL-L03`, `SU-L06` |

`dates_and_party_not_echoed` (gap G-02) applied to the first-pass server fetch of Dara Ayu and Bisma only; the live session cleared it (`DA-L01`, `AB-L01`).

Kept separate (not March stay quotes):

- Komaneka: TravelDeals one-night records for each target night ($433, $435, $435; room not identified), a March monthly figure of $458 a night, and a 90-day median of $307 (`KT-15`). Not summed.
- Dara Ayu: a July control total and an undated "Payangan Retreat" plan (`DA-10`, `DA-17`).
- Samaya: packages and "Book Now, Stay Later" terms (`SU-08`, `SU-09`).
- Ubud Padi: engine "Starting From" offers (`UP-13`).
- Hanging Gardens: gala-dinner fees on 24 and 31 December and optional extras (`HG-16`).

## Exact unit, private pool, and capacity

- **Hanging Gardens.** One-bedroom units are Riverside (100 sqm) and Signature (160 sqm), plus Panoramic from OTA listings (`HG-05`). The two-bedroom villa has two levels and sleeps 4; its bed set conflicts (`HG-06`). The Signature bed also conflicts, king versus queen plus sofa bed (`HG-07`). Occupancy conflicts at 2, 3, or 4 persons (`HG-08`). The operator states a private heated infinity pool for every villa, but an agency card says "Private pool: No" (`HG-09`).
- **Komaneka.** Three one-bedroom pool villas of 144-196 sqm (`KT-04`), whose names differ across sources (`KT-05`). Bale Daja is two storeys, 350 sqm, with two bedrooms and a 36 sqm L-shaped private pool, confirmed by a guest (`KT-06`, `KT-08`). Occupancy conflicts (`KT-07`). A Komaneka brand page for a "Two Bedroom Pool Villa" is not attributed to this resort (`KT-03`).
- **Samaya.** One-bedroom villas are Ayung (292 sqm), Hillside (392 sqm), and Hill View (392 sqm) (`SU-03`). The two-bedroom is 795 sqm and the three-bedroom 700 sqm (`SU-04`). Every type is a private pool villa (`SU-06`). Child rules conflict (`SU-05`), as does the villa count, 19 versus 18 (`SU-02`).
- **Dara Ayu.** One-bedroom and one-bedroom duplex villas (150 m2) and a two-bedroom villa (250 m2), each with an operator-stated private plunge pool (`DA-04`, `DA-07`). Occupancy conflicts between the operator pages and the engine (`DA-05`, `DA-06`). "Adults-only" conflicts with the stated child occupancy (`DA-03`).
- **Ubud Padi.** Only two one-bedroom villa types, each with a private pool; no larger layout exists (`UP-03`, `UP-05`, `UP-08`). Size and bed conflict (`UP-04`), as does the bathroom type (`UP-09`). OTAs give occupancy as 2; the operator's figure is pending (`UP-06`, `UP-07`).
- **Alaya.** Hotel rooms of 50-106 m2 with a shared pool only (`AL-04`, `AL-05`). Sister properties were not substituted (`AL-03`).
- **Bisma.** Rooms of 56-124 m2 with a shared rooftop pool only (`AB-02`, `AB-03`).

## Recent recurring complaints

- **Hanging Gardens.** Insects, creaking floors, and worn furniture recur from Dec 2025 to Nov 2026, and value is the weakest score (`HG-10`). In Aug 2025 a guest complained about the dining package; the GM replied that the menu was explained at check-in (`HG-11`). No reply to the insect reports was captured (`HG-18`).
- **Komaneka.** The main pool was under construction through 2025, sometimes without notice, and its status is still partial in 2026 (`KT-09`). Insects and frogs recur (`KT-10`). The owner replies to reviews (`KT-11`), but no reply to the construction complaints was captured (`KT-12`).
- **Samaya.** Tired bathrooms and rooms, and steep terrain that requires a buggy (`SU-10`). Operator replies are on record (`SU-11`).
- **Dara Ayu.** In Nov 2026 a family reported mould on bedding, no air conditioning, and a fruit-related hospital visit. Management disputed the fruit finding (`DA-14`, `DA-15`). An aggregator's cleanliness score is 3.0/5.
- **Ubud Padi.** Ageing villas, open-bathroom pests, hot-water failures, noise, and coconuts falling into a pool, all through 2026 (`UP-10`). No operator reply was captured (`UP-11`).
- **Alaya.** Poor soundproofing, street noise, and odours (`AL-07`), with a management reply (`AL-08`). Renovation runs through Feb 2027 (`AL-06`).
- **Bisma.** Average soundproofing and pool-music overflow (`AB-09`). No operator reply was captured (`AB-10`).

## Verdicts

| Lead | Type | Verdict | Main reason |
|---|---|---|---|
| Komaneka at Tanggayuda | Villa | Keep for further review | Guest-confirmed private pools in one-bedroom and two-bedroom villas, close to Ubud; live itemized prices, comparable total blank |
| The Samaya Ubud | Villa | Keep for further review | Private pool in every villa type, from one to three bedrooms; live itemized Ayung Villa price on the Ubud property, comparable total blank (WIB deadline, repeater-rate wording) |
| Adiwana Dara Ayu Villas | Villa | Keep for further review | Live-confirmed exact-date totals, with private plunge pools; Payangan distance, adults-only conflict, and a serious Nov 2026 complaint |
| Hanging Gardens of Bali | Villa | Pending | Payangan distance, conflicting pool label, insect complaints; live itemized prices, comparable total blank |
| Ubud Padi Villas | Villa | Pending | One-bedroom only, ageing complaints; live prices, comparable total blank |
| Alaya Resort Ubud | Hotel alternative | Pending | No private pool, renovation; live price with a WIB deadline conflict |
| Adiwana Bisma | Hotel alternative | Pending | No private pool; live-confirmed totals, member figure and penalty conflict |

Reject: none.

## Workflow transfer notes versus Canggu

Transferred cleanly:

- The ledger shape, source and claim conventions, blocker codes, and the null comparable-total policy.
- The sub-area pattern: Pererenan in Canggu, Payangan in Ubud.
- Identity notes for brand siblings and sister properties.

Needed changes:

- Server fetch works on Omni Hotelier engines (`reserveonline.id`) and honors date and party parameters, but the page does not print them. That called for the new blocker code `dates_and_party_not_echoed` and control requests (`DA-10`).
- Several engines are script-rendered and needed a live browser. Handoff URLs were sometimes wrong: the Hanging Gardens link was a spa shop (the room engine is SynXis), and Komaneka and Alaya engines (D-EDGE) were found only through the operators' booking forms. The first Samaya Ubud route resolved to the Seminyak property (idbal27608); the operator's Ubud page form, posted with dates, reached the Ubud property (idbal27609).
- Live sessions must use the visible date picker when an engine ignores URL dates (Ubud Padi), and must record the deadline timezone exactly as printed (`AL-L03`, `KT-L03`).
- Destination-wide closure days (Nyepi) had to be recorded once and applied to all leads (`HG-17`).
- Single-night price series from aggregators needed their own "kept separate" handling (`KT-15`).

## New contract gaps

| ID | Gap | Blocks comparison |
|---|---|---|
| G-25 | Destination-wide closure days (Nyepi) have no field | No |
| G-26 | Date-conditional mandatory charges (gala dinners, seasonal surcharges) have no date window | Yes |
| G-27 | Single-night records for each night can be summed into a false stay total | Yes |
| G-28 | Booking channel (direct-only by email or WhatsApp, no engine) has no field | No |
| G-29 | Cancellation deadlines have no timezone or instant (WIB printed for WITA properties at Alaya and Samaya, explicit UTC+08:00, hotel local time) | No |

Existing gaps seen again: G-02, G-03, G-05, G-07, G-08, G-09, G-10, G-11, G-12, G-13, G-14, G-15, G-16, G-17, G-20, G-21, G-22, G-23. Ubud examples are in `canggu_and_uluwatu_gaps_reobserved`.

## Pending (not recovered)

- Mandatory-fee completeness for every priced lead; the guest-details and payment steps were not reached (`DA-13`, `AB-08`, `UP-L04`, `DA-L05`). Komaneka and Alaya are cleared through the extras step only (`KT-L06`, `AL-L06`).
- Member-price eligibility at Dara Ayu and Bisma (`DA-L03`, `AB-L04`); repeater-rate wording and the WIB deadline at The Samaya Ubud (`SU-L06`, `SU-L07`); plan windows and promo eligibility at Hanging Gardens, Komaneka, and Alaya (`HG-L06`, `KT-L04`, `AL-L04`).
- Komaneka unit details on the engine (`KT-L05`).
- Ubud Padi operator occupancy (`UP-07`).
- Operator replies for Hanging Gardens, Komaneka construction, Ubud Padi, and Bisma (`HG-18`, `KT-12`, `UP-11`, `AB-10`).
- Shared-catalog identity check for all seven leads.

Resolved by the live session: dated prices for Hanging Gardens, Komaneka, Ubud Padi, Alaya, and (in the follow-up) The Samaya Ubud (`HG-14`, `KT-16`, `UP-14`, `AL-12`, `SU-14`); the Alaya engine (`AL-10`); dates and party for Dara Ayu and Bisma; expanded Dara Ayu and Bisma terms, which conflict (`DA-12`, `AB-07`).

## Not done

- Live checks stopped at the rate list, rate details, or (Komaneka, Alaya) the extras-step cart; no guest-details or payment summary was reached, and each cart was emptied.
- No database or shared-catalog access, no SerpApi, no code changes, no publication.
- No guest details entered, no reservations, no payments, no logins or member sign-ups.
- No email or WhatsApp contact with operators.
