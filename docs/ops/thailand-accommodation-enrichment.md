# Thailand accommodation enrichment

The Thailand catalog has 70 HELM candidates, 35 in Bangkok and 35 in Phuket. Each city includes 25 hotel or resort candidates and 10 managed apartment candidates. The source JSON preserves the supplied HELM IDs and sourcing targets.

## Stage and price a batch

From the backend directory, use the environment for the isolated local HELM database. Configure SERPAPI_KEY on the server. The importer also accepts the existing HOTEL_LIVE_QUOTE_SERPAPI_KEY variable. The ordinary deployment migration is separate from the local --install-local-schema convenience flag.

    node --import tsx scripts/ops-thailand-accommodation-enrichment.ts --install-local-schema --budget 0
    node --import tsx scripts/ops-thailand-accommodation-enrichment.ts --limit 5 --budget 10 --market eg
    node --import tsx scripts/ops-thailand-accommodation-enrichment.ts --limit 5 --budget 10 --market us
    node --import tsx scripts/ops-thailand-accommodation-enrichment.ts --only HLM-BKK-HTL-001 --months 12 --weekends --budget 12 --market us

The budget is the maximum number of attempted searches for the run, including retries. The script reads the account balance and hourly limit before searching. New batches start with unattempted identities. Each completed property and price stays in Postgres. Already sampled date windows are skipped unless --resample is supplied. Use --retry and --only together to revisit an identity after checking the reason. The source list can be imported repeatedly with the same IDs.

Google Hotels discovery uses the Egypt market, with a vacation-rental search as a fallback for a managed apartment candidate. A result requires an exact name and in-city coordinates. The detail lookup must confirm the same token, name, address and coordinates. The separately maintained official identity source file can confirm an exact spelling variant using the operator’s published coordinates. Record the official name, location, link and verification date when adding these entries.

A price sample covers a three-night stay for one room or residence and two adults. A displayed price is eligible only when Google Hotels provides an explicit after-tax-and-fee total for the requested token, dates, occupancy, currency and market. The US-market pilot was used for tax-inclusive samples. The resulting USD prices describe that market, and staff must confirm an applicable traveler rate with the supplier. Monthly statistics report forward-looking observations and sample size by market. Empty windows have insufficient coverage and one observation is also insufficient for a monthly estimate.

One weekday observation per property for 12 months requires at least 840 successful price lookups. Adding the weekend sample doubles the target to 1,680. Discovery, retries and unavailable windows require extra requests. Interactive quotes query only published, mapped stays that pass the planner shortlisting rules. The traveler flow quotes the flights first and deducts the applicable transfers and at least one paid activity before comparing complete trip totals.

## Staff review and traveler availability

The Accommodation page in HELM Admin shows the source candidate, provider identity status, corroborated address and dated rate for staff review. Administrators can approve a supplier link to an existing published accommodation in the same city with an active unit. The link requires a recent rate in the selected market and an exact HELM ID or corroborating name and coordinates. The mapping and its audit event are saved together. The planner reads approved mappings, subject to publication, destination, occupancy and eligibility checks. Candidate records remain private during verification.

Continue the existing catalog publishing workflow for new properties. Before publication, verify property and room information, official contact and booking details, recent reviews and recurring risks, the HELM quality score, the right to display images, and short-stay authorization for apartments where applicable. A SerpApi identity or price check is evidence for only those two parts of the review. Properties still missing publication evidence stay unpublished. The traveler checkout still uses supplier confirmation.

## Backup and verification

The script writes outputs/accommodation-catalog-enriched.json with all candidates, the evidence ledger, after-tax observations, market-separated forward pricing coverage and the latest batch usage. Keep the export with staff records. The raw file is the reproducible import source. Tests cover import validation, strict identity matching, tax and date checks, supplier and market selection, planner eligibility, the Thailand booking budget flow and the audited approval against a disposable database.

- [SerpApi Google Hotels property details](https://serpapi.com/google-hotels-property-details)
- [SerpApi account quota](https://serpapi.com/account-api)


## Outstanding identity checks

- The Quarter Phromphong by UHG (HLM-BKK-HTL-008) lists 31 Soi Sukhumvit 31. Verify the exact provider entry at that address on the next batch. [Official property contact](https://www.quarterphromphong.com/contact.php)
- Samala Bangkok Sukhumvit 15 (HLM-BKK-HTL-009) appears in Google Hotels as Samala Bangkok Sukhumvit 15 by Kingston Hotels. Both official and Google pages list 43 Sukhumvit Soi 15. Confirm the SerpApi property token and coordinates before approving a mapping. [Official contact](https://www.samalahotelbangkok.com/contact/) · [Google Hotels listing](https://www.google.com/travel/hotels/entity/ChkI8f7tqbXfkc4BGg0vZy8xMWwzM3dzcXhfEAE)
- HOP INN Phuket Old Town (HLM-HKT-HTL-001) and HOP INN Phuket share the same street address on the operator's site. Confirm whether these are names for one property with the operator before attaching a token. [HOP INN Phuket Old Town](https://www.hopinnhotel.com/our-hotels/hop-inn-phuket-old-town) · [HOP INN Phuket](https://www.hopinnhotel.com/our-hotels/hop-inn-phuket)


## Local catalog publication trial

The fourteen matched properties have a sourced two-adult room or apartment for this trial. Run the local publisher in dry-run mode first. The second command uses the test administrator and the ordinary catalog lifecycle and audit services. It creates no rates or availability claims. An approved live mapping requires a stored after-tax observation in the chosen market. HOMA Phuket Town first needs such an observation.

    node --env-file=../../.env --import tsx scripts/ops-thailand-publish-test-accommodations.ts
    node --env-file=../../.env --import tsx scripts/ops-thailand-publish-test-accommodations.ts --publish-test
    node --env-file=../../.env --import tsx scripts/ops-thailand-accommodation-enrichment.ts --budget 0 --check-quota

With a verified Free Plan key in the ignored test environment file, resume one bounded catalog batch. Run the Cairo to Bangkok to Phuket to Cairo live walkthrough from the same test account before widening the batch. The publisher applies to the test catalog only. Review production publication evidence separately before going live.
