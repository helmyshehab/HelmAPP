-- Verified supplier inventory mappings: a supplier's own property, room or villa, and rate plan IDs,
-- each bound to an existing HELM record (catalog.places, catalog.accommodation_units, pricing.offers).
-- Additive only. No place, unit, offer, rate version, or evidence row is written or changed.
-- External IDs are namespaced: a property ID is unique per supplier, a unit ID per supplier property,
-- and a rate plan ID per supplier unit. Rows are append-only apart from one verification or rejection.

create table if not exists pricing.supplier_inventory_mappings (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references pricing.suppliers(id) on delete restrict,
  mapping_level text not null,
  external_id text not null,
  parent_mapping_id uuid null references pricing.supplier_inventory_mappings(id) on delete restrict,
  place_id uuid not null references catalog.places(id) on delete restrict,
  accommodation_unit_id uuid null references catalog.accommodation_units(id) on delete restrict,
  offer_id uuid null references pricing.offers(id) on delete restrict,
  verification_status text not null default 'claimed',
  source_type text not null,
  source_url text null,
  source_ref text null,
  retrieved_on date null,
  unit_evidence_id uuid null references catalog.accommodation_unit_evidence(id) on delete restrict,
  verified_at timestamptz null,
  verified_by uuid null,
  rejected_at timestamptz null,
  rejected_by uuid null,
  rejection_reason text null,
  notes text null,
  created_at timestamptz not null default now(),
  created_by uuid null,
  constraint supplier_inventory_mappings_level check (mapping_level in ('property', 'unit', 'rate_plan')),
  constraint supplier_inventory_mappings_external_id check (
    external_id ~ '\S' and external_id = btrim(external_id) and char_length(external_id) <= 200
  ),
  constraint supplier_inventory_mappings_shape check (
    (mapping_level = 'property' and parent_mapping_id is null and accommodation_unit_id is null and offer_id is null)
    or (mapping_level = 'unit' and parent_mapping_id is not null and accommodation_unit_id is not null and offer_id is null)
    or (mapping_level = 'rate_plan' and parent_mapping_id is not null and accommodation_unit_id is not null
        and offer_id is not null)
  ),
  constraint supplier_inventory_mappings_status check (verification_status in ('claimed', 'verified', 'rejected')),
  constraint supplier_inventory_mappings_source_type check (source_type in (
    'supplier_api', 'supplier_extranet', 'direct_confirmation', 'official_website', 'manual_research', 'other'
  )),
  constraint supplier_inventory_mappings_has_source check (
    coalesce(source_url ~ '\S', false) or coalesce(source_ref ~ '\S', false)
  ),
  constraint supplier_inventory_mappings_verified_dated check (
    verification_status <> 'verified' or (verified_at is not null and retrieved_on is not null)
  ),
  constraint supplier_inventory_mappings_rejected_reason check (
    verification_status <> 'rejected' or (rejected_at is not null and coalesce(rejection_reason ~ '\S', false))
  ),
  constraint supplier_inventory_mappings_unit_evidence check (
    (mapping_level = 'unit' or unit_evidence_id is null)
    and (mapping_level <> 'unit' or verification_status <> 'verified' or unit_evidence_id is not null)
  )
);

-- One HELM record per external ID in each namespace, and one external ID per HELM record and supplier.
-- Rejected rows stay as history and do not block a corrected mapping.
create unique index if not exists supplier_inventory_mappings_property_ref
  on pricing.supplier_inventory_mappings (supplier_id, external_id)
  where mapping_level = 'property' and verification_status <> 'rejected';
create unique index if not exists supplier_inventory_mappings_child_ref
  on pricing.supplier_inventory_mappings (parent_mapping_id, external_id)
  where mapping_level in ('unit', 'rate_plan') and verification_status <> 'rejected';
create unique index if not exists supplier_inventory_mappings_property_target
  on pricing.supplier_inventory_mappings (supplier_id, place_id)
  where mapping_level = 'property' and verification_status <> 'rejected';
create unique index if not exists supplier_inventory_mappings_unit_target
  on pricing.supplier_inventory_mappings (supplier_id, accommodation_unit_id)
  where mapping_level = 'unit' and verification_status <> 'rejected';
create unique index if not exists supplier_inventory_mappings_rate_plan_target
  on pricing.supplier_inventory_mappings (supplier_id, offer_id)
  where mapping_level = 'rate_plan' and verification_status <> 'rejected';
create index if not exists idx_supplier_inventory_mappings_unit
  on pricing.supplier_inventory_mappings (accommodation_unit_id, mapping_level)
  where verification_status = 'verified';

-- Parent, HELM record, and evidence consistency. Runs on insert and on the verification transition.
create or replace function pricing.enforce_supplier_inventory_mapping()
returns trigger
language plpgsql
set search_path = pricing, catalog, pg_temp
as $$
declare
  parent pricing.supplier_inventory_mappings%rowtype;
  v_parent_level text;
  v_category catalog.place_category;
  v_unit_place uuid;
  v_offer_unit uuid;
  v_offer_kind pricing.offer_subject_kind;
  ev catalog.accommodation_unit_evidence%rowtype;
begin
  if tg_op = 'UPDATE' then
    if new.supplier_id is distinct from old.supplier_id
       or new.mapping_level is distinct from old.mapping_level
       or new.external_id is distinct from old.external_id
       or new.parent_mapping_id is distinct from old.parent_mapping_id
       or new.place_id is distinct from old.place_id
       or new.accommodation_unit_id is distinct from old.accommodation_unit_id
       or new.offer_id is distinct from old.offer_id
       or new.source_type is distinct from old.source_type
       or new.created_at is distinct from old.created_at
       or new.created_by is distinct from old.created_by
    then
      raise exception 'supplier mapping identity and provenance are immutable; record a new mapping'
        using errcode = 'read_only_sql_transaction';
    end if;
    if old.verification_status = 'rejected'
       or (old.verification_status = 'verified' and new.verification_status <> 'rejected')
       or (old.verification_status = new.verification_status)
    then
      raise exception 'supplier mapping % can only move from claimed to verified, or to rejected', old.id
        using errcode = 'read_only_sql_transaction';
    end if;
    if new.verification_status = 'rejected' then
      if new.unit_evidence_id is distinct from old.unit_evidence_id
         or new.verified_at is distinct from old.verified_at
         or new.verified_by is distinct from old.verified_by
         or new.retrieved_on is distinct from old.retrieved_on
         or new.source_url is distinct from old.source_url
         or new.source_ref is distinct from old.source_ref
      then
        raise exception 'rejecting a supplier mapping keeps its verification record'
          using errcode = 'read_only_sql_transaction';
      end if;
      return new;
    end if;
  end if;

  if not exists (select 1 from pricing.suppliers s where s.id = new.supplier_id and s.is_active) then
    raise exception 'supplier % is not active', new.supplier_id using errcode = 'check_violation';
  end if;

  select category into v_category from catalog.places where id = new.place_id;
  if v_category is distinct from 'accommodation' then
    raise exception 'supplier mappings bind accommodation places only' using errcode = 'check_violation';
  end if;

  if new.mapping_level <> 'property' then
    v_parent_level := case new.mapping_level when 'unit' then 'property' else 'unit' end;
    select * into parent from pricing.supplier_inventory_mappings where id = new.parent_mapping_id;
    if parent.id is null
       or parent.supplier_id <> new.supplier_id
       or parent.mapping_level <> v_parent_level
       or parent.verification_status = 'rejected'
       or parent.place_id <> new.place_id
       or (new.mapping_level = 'rate_plan' and parent.accommodation_unit_id <> new.accommodation_unit_id)
    then
      raise exception 'a % mapping needs an active parent mapping from the same supplier and HELM record',
        new.mapping_level using errcode = 'check_violation';
    end if;
    if new.verification_status = 'verified' and parent.verification_status <> 'verified' then
      raise exception 'a % mapping can be verified only under a verified parent mapping', new.mapping_level
        using errcode = 'check_violation';
    end if;

    select place_id into v_unit_place from catalog.accommodation_units where id = new.accommodation_unit_id;
    if v_unit_place is distinct from new.place_id then
      raise exception 'accommodation unit % does not belong to the mapped property', new.accommodation_unit_id
        using errcode = 'check_violation';
    end if;
  end if;

  if new.mapping_level = 'rate_plan' then
    select subject_kind, accommodation_unit_id into v_offer_kind, v_offer_unit
    from pricing.offers where id = new.offer_id;
    if v_offer_kind is distinct from 'accommodation_unit' or v_offer_unit is distinct from new.accommodation_unit_id then
      raise exception 'offer % is not a rate plan of the mapped unit', new.offer_id using errcode = 'check_violation';
    end if;
  end if;

  if new.mapping_level = 'unit' and new.unit_evidence_id is not null then
    select * into ev from catalog.accommodation_unit_evidence where id = new.unit_evidence_id;
    if ev.id is null
       or ev.accommodation_unit_id <> new.accommodation_unit_id
       or ev.field_key <> 'exact_unit_identity'
       or ev.evidence_state <> 'verified'
    then
      raise exception 'unit evidence must be verified exact_unit_identity evidence for the mapped unit'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists supplier_inventory_mappings_enforce on pricing.supplier_inventory_mappings;
create trigger supplier_inventory_mappings_enforce
  before insert or update on pricing.supplier_inventory_mappings
  for each row execute function pricing.enforce_supplier_inventory_mapping();

-- Rejecting a property or unit mapping rejects its descendants, so they stop binding and their HELM records can be
-- mapped again under a corrected parent.
create or replace function pricing.cascade_supplier_inventory_mapping_rejection()
returns trigger
language plpgsql
set search_path = pricing, pg_temp
as $$
begin
  update pricing.supplier_inventory_mappings
    set verification_status = 'rejected', rejected_at = new.rejected_at, rejected_by = new.rejected_by,
        rejection_reason = case when new.rejection_reason like 'Parent mapping rejected: %' then new.rejection_reason
          else 'Parent mapping rejected: ' || new.rejection_reason end
    where parent_mapping_id = new.id and verification_status <> 'rejected';
  return null;
end;
$$;

drop trigger if exists supplier_inventory_mappings_cascade_rejection on pricing.supplier_inventory_mappings;
create trigger supplier_inventory_mappings_cascade_rejection
  after update of verification_status on pricing.supplier_inventory_mappings
  for each row
  when (new.verification_status = 'rejected' and old.verification_status <> 'rejected')
  execute function pricing.cascade_supplier_inventory_mapping_rejection();

create or replace function pricing.forbid_supplier_inventory_mapping_delete()
returns trigger
language plpgsql
set search_path = pricing, pg_temp
as $$
begin
  raise exception 'supplier mappings are kept as history; reject the mapping instead'
    using errcode = 'read_only_sql_transaction';
end;
$$;

drop trigger if exists supplier_inventory_mappings_no_delete on pricing.supplier_inventory_mappings;
create trigger supplier_inventory_mappings_no_delete
  before delete on pricing.supplier_inventory_mappings
  for each row execute function pricing.forbid_supplier_inventory_mapping_delete();

-- Idempotent import of one mapping. A repeat of the same mapping returns 'unchanged', a claimed
-- mapping seen again as verified returns 'verified', and a different HELM record for the same
-- external ID, or a different external ID for the same HELM record, raises unique_violation.
create or replace function pricing.record_supplier_mapping(
  p_supplier_code text,
  p_level text,
  p_external_id text,
  p_parent_mapping_id uuid,
  p_place_id uuid,
  p_unit_id uuid,
  p_offer_id uuid,
  p_status text,
  p_source_type text,
  p_source_url text,
  p_source_ref text,
  p_retrieved_on date,
  p_unit_evidence_id uuid default null,
  p_actor uuid default null,
  p_notes text default null
)
returns table (outcome text, mapping_id uuid)
language plpgsql
set search_path = pricing, pg_temp
as $$
declare
  v_supplier uuid;
  existing pricing.supplier_inventory_mappings%rowtype;
  v_id uuid;
begin
  if p_status not in ('claimed', 'verified') then
    raise exception 'imports record claimed or verified mappings, not %', p_status using errcode = 'check_violation';
  end if;
  select id into v_supplier from pricing.suppliers where code = p_supplier_code and is_active;
  if v_supplier is null then
    raise exception 'supplier % is not active', p_supplier_code using errcode = 'no_data_found';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pricing.supplier_inventory_mappings:' || v_supplier::text, 0));

  select * into existing from pricing.supplier_inventory_mappings m
  where m.supplier_id = v_supplier and m.mapping_level = p_level and m.external_id = p_external_id
    and m.parent_mapping_id is not distinct from p_parent_mapping_id and m.verification_status <> 'rejected';
  if existing.id is not null then
    if existing.place_id is distinct from p_place_id
       or existing.accommodation_unit_id is distinct from p_unit_id
       or existing.offer_id is distinct from p_offer_id
    then
      raise exception 'conflicting supplier mapping: % % % already maps to another HELM record',
        p_supplier_code, p_level, p_external_id using errcode = 'unique_violation';
    end if;
    if existing.verification_status = 'claimed' and p_status = 'verified' then
      update pricing.supplier_inventory_mappings
        set verification_status = 'verified', verified_at = now(), verified_by = p_actor,
            retrieved_on = p_retrieved_on, unit_evidence_id = p_unit_evidence_id,
            source_url = coalesce(p_source_url, source_url), source_ref = coalesce(p_source_ref, source_ref)
        where id = existing.id;
      return query select 'verified'::text, existing.id;
      return;
    end if;
    return query select 'unchanged'::text, existing.id;
    return;
  end if;

  select * into existing from pricing.supplier_inventory_mappings m
  where m.supplier_id = v_supplier and m.mapping_level = p_level and m.verification_status <> 'rejected'
    and case p_level
      when 'property' then m.place_id = p_place_id
      when 'unit' then m.accommodation_unit_id = p_unit_id
      else m.offer_id = p_offer_id
    end;
  if existing.id is not null then
    raise exception 'conflicting supplier mapping: the HELM record is already mapped to % % %',
      p_supplier_code, p_level, existing.external_id using errcode = 'unique_violation';
  end if;

  insert into pricing.supplier_inventory_mappings (
    supplier_id, mapping_level, external_id, parent_mapping_id, place_id, accommodation_unit_id, offer_id,
    verification_status, source_type, source_url, source_ref, retrieved_on, unit_evidence_id,
    verified_at, verified_by, notes, created_by
  ) values (
    v_supplier, p_level, p_external_id, p_parent_mapping_id, p_place_id, p_unit_id, p_offer_id,
    p_status, p_source_type, p_source_url, p_source_ref, p_retrieved_on, p_unit_evidence_id,
    case when p_status = 'verified' then now() end, case when p_status = 'verified' then p_actor end,
    p_notes, p_actor
  )
  returning id into v_id;
  return query select 'inserted'::text, v_id;
end;
$$;

-- Payable exact-unit quotes in the shared quote cache name their supplier inventory and include
-- every mandatory fee. Rows already present are left alone; new and refreshed rows are checked.
alter table planner.provider_quote_evidence
  drop constraint if exists provider_quote_evidence_unit_quote_payable;
alter table planner.provider_quote_evidence
  add constraint provider_quote_evidence_unit_quote_payable check (
    provider <> 'hotel_unit_rates'
    or (
      payload ->> 'contract' = 'helm.exact-unit-quote.v2'
      and payload ->> 'mandatoryFeeCompleteness' = 'complete'
      and payload ->> 'quoteSource' in ('supplier_rates', 'written_quote')
      and coalesce(payload ->> 'supplierPropertyRef', '') ~ '\S'
      and coalesce(payload ->> 'supplierUnitRef', '') ~ '\S'
      and coalesce(payload ->> 'supplierRatePlanRef', '') ~ '\S'
    )
  ) not valid;

alter table pricing.supplier_inventory_mappings enable row level security;
alter table pricing.supplier_inventory_mappings force row level security;

drop policy if exists supplier_inventory_mappings_staff_read on pricing.supplier_inventory_mappings;
create policy supplier_inventory_mappings_staff_read on pricing.supplier_inventory_mappings
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

revoke all on pricing.supplier_inventory_mappings from public, helm_anon;
revoke insert, update, delete on pricing.supplier_inventory_mappings from helm_authenticated;
grant select on pricing.supplier_inventory_mappings to helm_authenticated;
revoke all on function pricing.record_supplier_mapping(
  text, text, text, uuid, uuid, uuid, uuid, text, text, text, text, date, uuid, uuid, text
) from public;
