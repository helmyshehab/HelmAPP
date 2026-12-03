# Catalog enrichment (Prompt 4)

Staff workflow: resolved spreadsheet intake row + approved source excerpts → mock AI draft catalog revision with field-level evidence.

## Gates

- Starts only from a successfully applied intake row (`created`, `revision_created`, or `matched_unchanged`) with a canonical `outcome_entity_id`.
- Preview matches, conflicts, failed/skipped rows, and client-supplied entity IDs cannot start enrichment.
- If the row already created a staff revision, it is preserved as `priorRevisionId` beside the enrichment draft.

## Source permissions

Independent flags: retrieve, retain, model processing, traveler display. Default deny.  
`approval_reference` is the authorizing staff record. A URL or workbook `permission_reference` may aid review but never authorizes processing alone.

Raw excerpts and job payloads are staff-only. Retention purges excerpt text. Logs must not contain raw excerpts, workbook bytes, staff notes, or complete prompts.

Outbound fetch, scrape, real provider calls, and paid spend are **disabled** in this PR. The mock adapter reports synthetic latency and `$0` spend.

## Jobs

Fingerprint over intake row, entity, `content_revision`, evidence/permission versions, and contract `helm.enrichment.result.v1`.  
Postgres unique index dedupes concurrent starts. Claim tokens fence expired workers. Provider work runs outside DB transactions; finalize rechecks claim, identity, permissions, and `content_revision` before creating the draft revision and evidence atomically.

Each applied enrichment field stores a durable citation to the exact job excerpt and captured `permission_version` (`catalog.enrichment_field_citations`). Publication rechecks only permissions cited by enrichment values that still remain on the place. Review-context-only excerpts do not affect publication. Missing citation links for a remaining enrichment value fail closed.

## Review

Operators start enrichment and submit drafts. Administrators approve/reject/publish through existing provenance and lifecycle endpoints. Generating a proposal never applies or publishes it.

## Pilot dependency

Synthetic Phuket fixtures gate CI. A staff-selected Phuket workbook with approved excerpts is required for the real-data pilot accuracy report.
