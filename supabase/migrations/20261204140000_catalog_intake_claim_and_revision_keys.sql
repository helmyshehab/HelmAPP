-- Prompt 3 follow-up: claim ownership tokens + revision idempotency keys for intake.

alter table catalog.import_intake_batches
  add column if not exists apply_claim_token uuid;

comment on column catalog.import_intake_batches.apply_claim_token is
  'Opaque ownership token for the current apply claim; required to mutate rows, release, or finalize.';

alter table catalog.entity_revisions
  add column if not exists idempotency_key text;

alter table catalog.entity_revisions
  drop constraint if exists entity_revisions_idempotency_key_len;

alter table catalog.entity_revisions
  add constraint entity_revisions_idempotency_key_len
  check (
    idempotency_key is null
    or (
      char_length(idempotency_key) >= 8
      and char_length(idempotency_key) <= 200
    )
  );

create unique index if not exists uq_entity_revisions_idempotency_key
  on catalog.entity_revisions (idempotency_key)
  where idempotency_key is not null;
