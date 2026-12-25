# Theanna draft preparation (research and disposable import), March 2027

One unpublished Theanna draft for Canggu. Shared catalog apply is not authorized. Bali stays unpublished. Exact-room stays stay off. No SerpApi, supplier contact, reservation, hold, or payment was used.

This batch uses:

- the saved Bali import preview and first draft batch
- the PR #162 Theanna pre-booking handoff
- the private full-status Bali identity export, kept outside Git

## Files

- `identity-review.json` and `identity-review.md`: full-status duplicate check, including the address and coordinate limit
- `draft-record.json`: the single prepared draft, with room and pool claims at their recorded verification level
- `import.json`: one `helm.catalog.import.v1` place row. Destinations are omitted so the existing Canggu destination is reused
- `report.md`: disposable preview, apply, replay, conflict, and mixed-batch results

The checkout observation IDR 5,436,936 and its cancellation terms stay in research. They are not a bookable rate, rate version, or traveler total.

## Recheck

The import payload is a draft create under destination slug `canggu`. Apply it only on a disposable loopback `helm_qa_` database that already holds Canggu destination `314581a8-4cf1-4c86-ba4b-c7186112d634`.

Bali baseline and enrichment `--check` stay the saved read-only preview workflow in `data/research/bali-draft-batch-2027-03/README.md`.
