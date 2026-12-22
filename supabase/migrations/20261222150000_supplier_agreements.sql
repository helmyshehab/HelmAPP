-- Verified supplier agreements: what an existing supplier may sell for HELM, on which dates, and on which
-- commercial terms. Additive only; no supplier, mapping, catalog, offer, or rate row is written or changed.
-- Contract documents and connection credentials stay outside the database; rows hold references only.
-- Rows are append-only: terms never change after insert, and a new version is a new row. Status moves
-- claimed -> verified | rejected, and verified -> revoked. A verified version that a later-starting version
-- supersedes stays verified and records the last day it covers (ended_on), so authority has no gap. Verified
-- coverage for the same supplier and scope never overlaps; the exclusion constraint also serializes concurrent
-- approvals.

create table if not exists pricing.supplier_agreements (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references pricing.suppliers(id) on delete restrict,
  scope text not null default 'accommodation',
  contract_ref text not null,
  source_type text not null,
  source_ref text not null,
  retrieved_on date null,
  merchant_of_record text not null,
  pricing_model text not null,
  commission_percent numeric(5, 2) null,
  pricing_terms text null,
  booking_channel text not null,
  -- Both dates are inclusive; a null end is open-ended.
  effective_from date not null,
  effective_until date null,
  supersedes_agreement_id uuid null references pricing.supplier_agreements(id) on delete restrict,
  verification_status text not null default 'claimed',
  verified_at timestamptz null,
  verified_by uuid null,
  rejected_at timestamptz null,
  rejected_by uuid null,
  rejection_reason text null,
  revoked_at timestamptz null,
  revoked_by uuid null,
  revocation_reason text null,
  -- Set when a verified later-starting version takes over: coverage ends on ended_on, inclusive.
  ended_on date null,
  ended_at timestamptz null,
  ended_by uuid null,
  ended_by_agreement_id uuid null references pricing.supplier_agreements(id) on delete restrict,
  notes text null,
  created_at timestamptz not null default now(),
  created_by uuid null,
  constraint supplier_agreements_scope check (scope in ('accommodation')),
  constraint supplier_agreements_refs check (
    contract_ref ~ '\S' and contract_ref = btrim(contract_ref) and char_length(contract_ref) <= 200
    and source_ref ~ '\S' and source_ref = btrim(source_ref) and char_length(source_ref) <= 500
    and contract_ref !~ '[\r\n]' and source_ref !~ '[\r\n]'
  ),
  constraint supplier_agreements_source_type check (source_type in (
    'signed_contract', 'supplier_extranet', 'supplier_api_terms', 'direct_confirmation', 'other'
  )),
  constraint supplier_agreements_merchant_of_record check (merchant_of_record in ('helm', 'supplier')),
  constraint supplier_agreements_pricing_model check (
    (pricing_model = 'net' and commission_percent is null)
    or (pricing_model = 'commission' and commission_percent > 0 and commission_percent <= 100)
  ),
  constraint supplier_agreements_pricing_terms check (
    pricing_terms is null or (pricing_terms ~ '\S' and char_length(pricing_terms) <= 500)
  ),
  constraint supplier_agreements_booking_channel check (booking_channel in ('api', 'extranet', 'email')),
  constraint supplier_agreements_dates check (effective_until is null or effective_until >= effective_from),
  constraint supplier_agreements_status check (
    verification_status in ('claimed', 'verified', 'rejected', 'revoked')
  ),
  constraint supplier_agreements_verified_dated check (
    verification_status not in ('verified', 'revoked')
    or (verified_at is not null and verified_by is not null and retrieved_on is not null)
  ),
  constraint supplier_agreements_rejected_reason check (
    verification_status <> 'rejected'
    or (rejected_at is not null and rejected_by is not null and coalesce(rejection_reason ~ '\S', false))
  ),
  constraint supplier_agreements_revoked_reason check (
    verification_status <> 'revoked'
    or (revoked_at is not null and revoked_by is not null and coalesce(revocation_reason ~ '\S', false))
  ),
  constraint supplier_agreements_ended check (
    (ended_on is null and ended_at is null and ended_by is null and ended_by_agreement_id is null)
    or (ended_on is not null and ended_at is not null and ended_by is not null and ended_by_agreement_id is not null
      and ended_on >= effective_from and (effective_until is null or ended_on < effective_until))
  ),
  constraint supplier_agreements_no_verified_overlap exclude using gist (
    supplier_id with =,
    scope with =,
    daterange(effective_from, least(effective_until, ended_on), '[]') with &&
  ) where (verification_status = 'verified')
);

create index if not exists idx_supplier_agreements_supplier
  on pricing.supplier_agreements (supplier_id, scope, effective_from);

-- Terms and provenance are immutable; only the one-way status transition and its own fields may change.
create or replace function pricing.enforce_supplier_agreement()
returns trigger
language plpgsql
set search_path = pricing, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.verification_status <> 'claimed' or new.verified_at is not null or new.rejected_at is not null
       or new.revoked_at is not null or new.ended_on is not null or new.ended_by_agreement_id is not null then
      raise exception 'supplier agreements are recorded as claimed and verified separately'
        using errcode = 'check_violation';
    end if;
    if new.supersedes_agreement_id is not null and not exists (
      select 1 from pricing.supplier_agreements p
      where p.id = new.supersedes_agreement_id and p.supplier_id = new.supplier_id and p.scope = new.scope
    ) then
      raise exception 'a superseding agreement must follow an agreement of the same supplier and scope'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.verification_status <> 'rejected' and (new.rejected_at, new.rejected_by, new.rejection_reason)
       is distinct from (old.rejected_at, old.rejected_by, old.rejection_reason)
     or new.verification_status <> 'revoked' and (new.revoked_at, new.revoked_by, new.revocation_reason)
       is distinct from (old.revoked_at, old.revoked_by, old.revocation_reason) then
    raise exception 'supplier agreement rejection and revocation records are set only by that transition'
      using errcode = 'read_only_sql_transaction';
  end if;

  if (new.id, new.supplier_id, new.scope, new.contract_ref, new.source_type, new.source_ref, new.merchant_of_record,
      new.pricing_model, new.commission_percent, new.pricing_terms, new.booking_channel, new.effective_from,
      new.effective_until, new.supersedes_agreement_id, new.notes, new.created_at, new.created_by)
     is distinct from
     (old.id, old.supplier_id, old.scope, old.contract_ref, old.source_type, old.source_ref, old.merchant_of_record,
      old.pricing_model, old.commission_percent, old.pricing_terms, old.booking_channel, old.effective_from,
      old.effective_until, old.supersedes_agreement_id, old.notes, old.created_at, old.created_by)
  then
    raise exception 'supplier agreement terms and provenance are immutable; record a new agreement'
      using errcode = 'read_only_sql_transaction';
  end if;

  if (new.ended_on, new.ended_at, new.ended_by, new.ended_by_agreement_id)
     is distinct from (old.ended_on, old.ended_at, old.ended_by, old.ended_by_agreement_id) then
    -- Coverage may only be shortened, while verified, by a verified version of this agreement starting the next day.
    if not (old.verification_status = 'verified' and new.verification_status = 'verified'
      and (new.verified_at, new.verified_by, new.retrieved_on) is not distinct from
        (old.verified_at, old.verified_by, old.retrieved_on)
      and new.ended_on is not null and (old.ended_on is null or new.ended_on < old.ended_on)
      and exists (
        select 1 from pricing.supplier_agreements n
        where n.id = new.ended_by_agreement_id and n.supersedes_agreement_id = old.id
          and n.effective_from = new.ended_on + 1
      )) then
      raise exception 'supplier agreement % coverage ends only when a later version of it takes over', old.id
        using errcode = 'read_only_sql_transaction';
    end if;
    return new;
  end if;

  if not (
    (old.verification_status = 'claimed' and new.verification_status in ('verified', 'rejected'))
    or (old.verification_status = 'verified' and new.verification_status = 'revoked')
  ) then
    raise exception 'supplier agreement % can move only from claimed to verified or rejected, or from verified to revoked',
      old.id using errcode = 'read_only_sql_transaction';
  end if;

  if new.verification_status = 'verified' then
    if new.retrieved_on is distinct from old.retrieved_on and old.retrieved_on is not null then
      raise exception 'supplier agreement retrieval date is immutable once set' using errcode = 'read_only_sql_transaction';
    end if;
    if not exists (select 1 from pricing.suppliers s where s.id = new.supplier_id and s.is_active) then
      raise exception 'supplier % is not active', new.supplier_id using errcode = 'check_violation';
    end if;
  elsif new.verified_at is distinct from old.verified_at or new.verified_by is distinct from old.verified_by
     or new.retrieved_on is distinct from old.retrieved_on then
    raise exception 'supplier agreement verification record is immutable' using errcode = 'read_only_sql_transaction';
  end if;
  return new;
end;
$$;

drop trigger if exists supplier_agreements_enforce on pricing.supplier_agreements;
create trigger supplier_agreements_enforce
  before insert or update on pricing.supplier_agreements
  for each row execute function pricing.enforce_supplier_agreement();

create or replace function pricing.forbid_supplier_agreement_delete()
returns trigger
language plpgsql
set search_path = pricing, pg_temp
as $$
begin
  raise exception 'supplier agreements are kept as history; reject or revoke the agreement instead'
    using errcode = 'read_only_sql_transaction';
end;
$$;

drop trigger if exists supplier_agreements_no_delete on pricing.supplier_agreements;
create trigger supplier_agreements_no_delete
  before delete on pricing.supplier_agreements
  for each row execute function pricing.forbid_supplier_agreement_delete();

-- Whether a supplier has verified authority for a scope on a date: an active supplier and one verified agreement
-- covering that date. Claimed, rejected, revoked, expired, ended, or not-yet-effective agreements give no authority.
create or replace function pricing.supplier_authority_on(p_supplier_id uuid, p_scope text, p_on date)
returns table (agreement_id uuid, merchant_of_record text, pricing_model text, commission_percent numeric,
  booking_channel text, effective_from date, effective_until date)
language sql
stable
set search_path = pricing, pg_temp
as $$
  select a.id, a.merchant_of_record, a.pricing_model, a.commission_percent, a.booking_channel,
    a.effective_from, least(a.effective_until, a.ended_on)
  from pricing.supplier_agreements a
  join pricing.suppliers s on s.id = a.supplier_id and s.is_active
  where a.supplier_id = p_supplier_id and a.scope = p_scope and a.verification_status = 'verified'
    and daterange(a.effective_from, least(a.effective_until, a.ended_on), '[]') @> p_on
$$;

alter table pricing.supplier_agreements enable row level security;
alter table pricing.supplier_agreements force row level security;

drop policy if exists supplier_agreements_staff_read on pricing.supplier_agreements;
create policy supplier_agreements_staff_read on pricing.supplier_agreements
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

revoke all on pricing.supplier_agreements from public, helm_anon;
revoke insert, update, delete on pricing.supplier_agreements from helm_authenticated;
grant select on pricing.supplier_agreements to helm_authenticated;
revoke all on function pricing.supplier_authority_on(uuid, text, date) from public;
