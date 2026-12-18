# Bali pilot summary: Uluwatu, Canggu, Ubud, Seminyak (March 2027)

Status: research only. Not publishable (`publication_allowed: false` in every ledger). No database writes, no shared-catalog access, no SerpApi, no code changes, no commits.
Seed: `data/research/helm_expansion_seed_v2.json`, SHA-256 `17042FB8DBC18F3E9C519B93DA1E7657C680FE530E06D5F0B34AD6EEEA2E49AE`, unchanged (checked 2026-12-18).
Target stay for every pilot: 12-15 March 2027, 3 nights, 2 adults, 0 children.
Checkpoint: `bali-pilot-checkpoint-2027-03.json`. Per-destination evidence: `<destination>-pilot-2027-03/research-report.md` and `proposed-normalized-records.json`.

## Pilot counts versus the Bali target

The Bali target is **110 verified private-pool units** and **65 hotels and resorts**. The pilots below are not progress toward that target yet. No shared-catalog identity check ran in any pilot, and every ledger records `verified_exact_units: 0`. Pilot counts are research leads and evidence, not verified catalog units.

| | Uluwatu | Canggu | Ubud | Seminyak | Total |
| --- | --- | --- | --- | --- | --- |
| Leads reviewed (villa + hotel alternative) | 7 (5 + 2) | 7 (5 + 2) | 7 (5 + 2) | 7 (5 + 2) | 28 (20 + 8) |
| Villa leads with a supported private pool on a named unit | 5 of 5 | 4 of 5 | 5 of 5 | 5 of 5 | 19 of 20 |
| Leads with an exact-date public price observation (three-night total or all three nightly rates shown) | 4 | 5 | 7 | 6 | 22 |
| Villa leads with both of the above | 2 | 3 | 5 | 5 | 15 |
| Comparable totals | 0 | 0 | 0 | 0 | 0 |
| Verified exact units toward the 110 target | 0 | 0 | 0 | 0 | 0 |
| Hotels or resorts verified toward the 65 target | 0 | 0 | 0 | 0 | 0 |
| Verdicts: keep for further review / pending / reject | 3 / 4 / 0 | 2 / 5 / 0 | 3 / 4 / 0 | 2 / 5 / 0 | 10 / 18 / 0 |
| Ledger sources / claims | 60 / 145 | 62 / 93 | 95 / 146 | 83 / 139 | 300 / 523 |

Counting notes:

- "Supported private pool on a named unit" means a supported claim ties a private pool to a specific unit type. Several of these carry recorded conflicts: an agency label disagreeing (Hanging Gardens), pool wording (Samaya Seminyak, Disini), a possible lock-off (Pradha 1BR), or operator-only evidence (Karma). Canggu's fifth villa lead, Villa Berawa, is excluded because its identity is unresolved between two candidates.
- An exact-date observation means the engine displayed, in a live check, a three-night total for the target dates and party, or each of the three nightly rates (The Wolas, whose sum matches its tax line). Alila Seminyak and Alila Villas Uluwatu displayed average nightly rates only and are not counted. Uluwatu counts Uluwatu Surf Villas, Hideaway, Mahi Mahi (Booking.com, the one public alternative, because the official site has no engine) and PinkCoco (totals displayed in EGP only). Canggu now counts FRii: the earlier "no offers" capture missed the collapsed room list. Karma Kandara, Radisson Blu, Villa Berawa and Villa M have no dated three-night price.
- "Villa leads with both" counts Hideaway in Uluwatu but not Mahi Mahi, because Booking.com labelled its dated row only "Villa" and the mapping to the private-pool unit is pending.
- The comparable total stays blank everywhere because no engine was taken past the extras step, so mandatory-fee completeness at the final step is unknown for every observation, and every observation carries a further eligibility or terms blocker.

## Per-destination status

| Destination | Exact-unit private-pool evidence | Valid exact-date price observation | Comparable total | What remains open |
| --- | --- | --- | --- | --- |
| Uluwatu | Alila 2BR cliff villa, Hideaway pool suites and villas, Uluwatu Surf Villas named units, Mahi Mahi 1BR; Karma operator claim only | Uluwatu Surf Villas: 31 units priced, e.g. Cliff Front 1 Meru USD 3,357.75 incl. 21%; Hideaway 1BR Garden Pool Villa IDR 4,991,250; Mahi Mahi unnamed Villa row Rp 11,301,444 (OTA); PinkCoco Grande Pool EGP 19,123.48; Alila average nightly only | Blank | Hideaway fee split and promotion windows; Mahi Mahi unit mapping and payment; PinkCoco IDR amount; Alila stay total; Karma and Radisson quotes (no public offer); Radisson pool privacy; USV penalty schedule and pool exclusivity for 17 units; Karma and Alila occupancy |
| Canggu | Ametis Premiere, Theanna Aine (guest-corroborated), Bali Dream 1BR, Villa M units; Villa Berawa identity unresolved | Ametis, Theanna, Bali Dream, Eastin, FRii | Blank | Ametis member-only eligibility; Theanna and Bali Dream adult/child split; Bali Dream fee conflict; FRii fee split; Villa Berawa identity (seed decision or catalog access); Villa M quote (no engine, no dated OTA price; removal from the shortlist proposed) |
| Ubud | Komaneka (guest-corroborated), Samaya, Dara Ayu, Ubud Padi; Hanging Gardens engine-listed but an agency label conflicts | Hanging Gardens, Komaneka, Samaya Ubud, Dara Ayu, Ubud Padi, Alaya, Bisma | Blank | Samaya repeater-rate wording and WIB deadline; member-price eligibility at Dara Ayu and Bisma; conflicting deposit and penalty wording; WIB deadline at Alaya; Komaneka deal and promo window; plan windows |
| Seminyak | Samaya 1BR, Disini 1BR, Wolas, Impiana (guest-corroborated), Pradha (1BR lock-off conflict); Alila Penthouse only, among hotels | Samaya, Disini, Wolas (per-night sum, no total printed), Impiana, Pradha, IZE; Alila average nightly only | Blank | WIB deadlines at Samaya and Impiana; priced-unit location not shown at Samaya and section not named at Impiana; Impiana plan renamed in the cart; no 2BR offered at Samaya or Wolas; Disini season-dependent cancellation; Pradha and IZE plan eligibility; IZE Early Bird validity text excludes March 2027; Alila stay total (averages only, also in rate details) |

## Live browser checks in this batch (Ubud and Seminyak)

All 14 properties have a saved outcome. Checks ran on 2026-12-18 in a signed-out browser and stopped at the rate list, rate details, or extras-step cart, before guest details. Every cart was emptied.

| Outcome | Properties |
| --- | --- |
| Completed with a displayed three-night total (The Wolas: three nightly rates, no printed total) | Ubud Padi, Adiwana Dara Ayu, Adiwana Bisma, Hanging Gardens, Komaneka, Alaya, The Samaya Ubud (follow-up); The Samaya Seminyak, Disini, The Wolas, Impiana, Pradha, IZE |
| Completed with average nightly rates only | Alila Seminyak |
| Blocked | None |

### Targeted follow-up (12-15 March 2027, 2 adults, 0 children)

| Property | Check | Cleared | Still open | Claims |
| --- | --- | --- | --- | --- |
| The Samaya Ubud | Fresh route from the operator's Ubud page | Booking screen shows "The Samaya Ubud Bali", Banjar Baung, Desa Sayan (D-EDGE idbal27609). Ayung Villa, Best Available Rate (cancellable): IDR 39,900,000 = net 32,975,206.61 + service 3,297,520.66 + VAT 3,627,272.73 | WIB deadline (26 Feb 2027 14:00 WIB) for a WITA property; plan terms describe a repeater rate for returning guests; checkout not reached. No OTA needed | `SU-L03`, `SU-L05`, `SU-L06`, `SU-L07` |
| Alila Seminyak | Hyatt public rate details and policies | Standard Rate needs no sign-in; member plans need join or sign-in; no resort fee named | Only Avg/Night shown (Terrace Suite Standard IDR 6,997,320); no nightly breakdown or stay total before the reservation page; policies say taxes and service apply unless stated. Stay total left blank | `AS-L03`, `AS-L06`, `AS-L07` |
| Komaneka (Ubud villa) | Extras-step cart | 3 x IDR 8,031,100 = IDR 24,093,300, tax and service included; extra bed optional | Deal-of-the-day window and GETMORE promo eligibility; final step | `KT-L06`, `KT-L04` |
| Alaya (Ubud hotel) | Extras-step cart for Ubud Escape - Room Only only (the Promotion Rates - Room Only total of IDR 9,868,650 comes from the rate list, `AL-L02`) | Ubud Escape: service IDR 676,199.01 and VAT IDR 743,818.91 itemized; five optional extras | Ubud Escape cart total stays at the pre-tax IDR 6,761,990.08; Promotion Rates tax split not itemized; WIB deadline; promotion window | `AL-L06`, `AL-L02`, `AL-L03`, `AL-L04` |
| Impiana (Seminyak villa) | Extras-step cart and room details | 1BR 190 m2, private pool, max 3; 3 x IDR 4,131,000 = IDR 12,393,000 with service and VAT included; six optional extras | Cart renames the plan "Best Available Rate"; WIB deadline; section not named | `IP-L05`, `IP-L06`, `IP-L07` |
| IZE (Seminyak hotel) | Booking conditions | Early Bird is non-refundable; conditions name no membership requirement or added fee | Early Bird validity text excludes March 2027; member plans unlabelled; Flexible conditions did not open; tax not itemized | `IZ-L06`, `IZ-L03` |

## Public-research pass for the nine outstanding Uluwatu and Canggu leads (2026-12-18)

Signed-out checks for 12-15 March 2027, 2 adults, 0 children: official booking route first, at most one public alternative per property, about 90 seconds per property, stopped at the rate list before guest details. Averages and off-date prices stay out of exact-stay totals; every comparable total stays blank.

| Property | Outcome | Closed by public evidence | Now needs | Claims |
| --- | --- | --- | --- | --- |
| Hideaway (Uluwatu villa) | Exact-date official-engine offer: 1BR Garden Pool Villa IDR 4,991,250 (Book Direct, Save More) or IDR 4,356,000 (Early Bird), incl. taxes and fees | Dated price; operator address and map pin | Supplier: fee split, promotion windows, reschedule cut-off | `H-L01`, `H-L03`, `H-L04`, `H-L05` |
| Mahi Mahi (Uluwatu villa) | No official engine; Booking.com exact-date offer for an unnamed 100 m2 private-pool Villa: Rp 11,301,444 (free cancellation) or Rp 9,498,817 (non-refundable) | Dated OTA price; booking route; public street address | Supplier: unit mapping, payment method, direct price; official coordinates | `M-L01`, `M-L02`, `M-L03`, `M-L04`, `M-L05` |
| Alila Villas Uluwatu | Hyatt dated average only: 2BR Cliff Edge IDR 55,506,150 Avg/Night | Official address; deposit and cancellation wording (1BR panel) | Supplier: three nightly rates, tax and service, stay total | `A-L01`, `A-L02`, `A-L03`, `A-L04` |
| Karma Kandara (Uluwatu villa) | No offer: the group engine no longer lists Kandara | Official address and map pin; member-only access with free membership | Supplier quote | `K-L01`, `K-L02`, `K-L03`, `K-L04` |
| Radisson Blu (Uluwatu hotel) | No offer. Official widget did not return a dated search within the budget; follow-up on Booking.com confirmed the property, dates and party, then stated "unavailable on our site for your dates". Off-date suggestions (from Rp 9,990,000 for 10-13 or 11-14 Mar) excluded | Official address and coordinates; villa types; both public routes tried | Supplier quote and pool privacy | `R-L01`, `R-L02`, `R-L03`, `R-L04`, `R-L05` |
| PinkCoco (Uluwatu hotel) | Exact-date official-engine offer shown in EGP only: Grande Pool EGP 19,123.48, Surfer Room EGP 14,676.16, ALL-IN, non-refundable | Dated observation; official address confirmed | Supplier: IDR amount and fee split | `P-L01`, `P-L02`, `P-L03` |
| Villa Berawa (Canggu villa) | Identity unresolved: the seed has only the name and the official domain still refuses connections; no rate linked | That public evidence cannot settle the identity | Seed-author decision or shared-catalog access | `B-L01`, `B-L02` |
| Villa M (Canggu villa) | No dated offer: official rates undated with no March season; Trip.com sign-in wall. Shortlist removal still proposed | Trip.com deposit policy | Supplier quote | `V-L01`, `V-L03`, `V-L04` |
| FRii (Canggu hotel) | Exact-date official-engine offer once the room list was expanded: FRII POOL VIEW Flexible Breakfast IDR 2,873,923; FRII SUPERIOR Room Only IDR 2,217,833 | Dated price; corrects the earlier "no offers" capture | Supplier: fee split, cancellation cut-off time | `F-L01`, `F-L02`, `F-L03` |

Handoff corrections found during the pass: Hanging Gardens' handoff engine was a spa shop (rooms are on SynXis); the Komaneka and Alaya engines (D-EDGE) were reached only through the operators' booking forms; the Wolas link failed and the offer-link format worked; the Pradha link had expired and its site form now posts to Book N Pay; Hyatt displayed USD by default.

## Contract gaps across the four pilots

There are 34 gaps in total: G-01 to G-16 (Uluwatu), G-17 to G-24 (Canggu), G-25 to G-29 (Ubud), and G-30 to G-34 (Seminyak). Two are new in this batch and come from live evidence:

| ID | Gap | Blocks comparison | Evidence |
| --- | --- | --- | --- |
| G-29 | Cancellation deadlines have no timezone or instant. Engines print WIB (UTC+07:00) for properties in WITA (UTC+08:00), explicit UTC+08:00, hotel local time, or a date only | No | Alaya, Samaya Ubud, Samaya Seminyak, Impiana (WIB); Komaneka (UTC+08:00); Ubud Padi (hotel time); Wolas (date only) |
| G-34 | The booking-engine property code behind a price has no verified mapping to the lead | Yes | The first Samaya Ubud route opened Samaya Seminyak (idbal27608), while the dated Ubud page form reached idbal27609; Pradha handoff link expired and the engine vendor changed |

Gaps seen most often in live checks: G-17 (member or loyalty eligibility), G-22 (plan windows and packages), G-05 (tax and service split), G-23 (struck-through reference prices), G-24 (display currency), and G-27 (per-night or average-nightly prices without a stay total).

## Follow-up groups

| Group | Leads | Artifact |
| --- | --- | --- |
| Ready for supplier follow-up (questions drafted, not sent) | 27: six tier-1 (Komaneka, Alaya, Impiana, IZE, The Samaya Ubud, Alila Seminyak), 18 tier-2 with dated observations (now including Hideaway, Mahi Mahi, Alila Villas Uluwatu, FRii and PinkCoco), and three tier-3 with no dated public offer (Karma Kandara, Villa M, Radisson Blu) | `bali-supplier-verification-checklist-2027-03.md` |
| Still needing public research | 0 | Checkpoint `follow_up_groups.needs_public_research` |
| Needing an identity decision | 1: Villa Berawa (seed author or shared catalog) | Checkpoint `follow_up_groups.needs_identity_decision` |
| Waiting for catalog access | All 28 (27 with a recorded address, 12 with coordinates) | `bali-catalog-identity-review-2027-03.md` |

## Missing evidence before any comparable total or verified unit

1. **Supplier fee confirmation.** The extras step (Komaneka, Alaya, Impiana) showed no mandatory extra, but the guest-details and payment steps were not reached. Closing evidence: a written supplier quote for the exact unit, plan and dates stating the payable total and that no other charge applies, or a final-step summary captured without entering guest details where an engine allows it.
2. **Rate eligibility.** Member, loyalty, agent, repeater and deal plans: Ametis, Dara Ayu, Bisma, Pradha, IZE, Alila, The Samaya Ubud (repeater wording), Komaneka (deal of the day, GETMORE). Closing evidence: plan terms naming who may book and the booking window, or a supplier statement that a first-time public guest qualifies for 12-15 March 2027.
3. **Deadline instants.** Exact cancellation instants with a timezone (G-29), and the full penalty text where wording conflicts (Alaya, both Samaya properties, Impiana WIB; Wolas date only; IZE Flexible). Closing evidence: supplier confirmation of the timezone, or terms that state an instant.
4. **Priced unit and plan identity.** Unit location and sold configuration for the priced unit: Samaya Seminyak location, Impiana section and the plan renamed in its cart, Pradha 1BR lock-off. Closing evidence: room details naming the section or building, and a cart or confirmation that keeps the results-page plan name.
5. **Alila stay totals (Seminyak and Uluwatu).** Closing evidence: a Hyatt reservation-page summary (before guest details) or a supplier quote with the three nightly rates, tax and service.
6. **Remaining Uluwatu and Canggu gaps.** Supplier quotes for Karma Kandara, Villa M and Radisson Blu (no public dated offer); the Mahi Mahi unit mapping and payment method; the PinkCoco IDR amount; fee splits for Hideaway and FRii. No public research remains. Villa Berawa needs the seed author's provenance or a shared-catalog record before any rate is linked; public research cannot close it.
7. **Identity.** A shared-catalog identity check for all 28 leads, required before any unit counts toward the 110 and 65 targets. Closing evidence: a read-only match of each lead to one catalog property by name, address and coordinates, with duplicates and sibling properties (Samaya Ubud vs Seminyak, IZE Seminyak vs Canggu) separated. This needs shared-catalog access, which was outside this batch.
