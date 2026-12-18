-- Exact-unit accommodation evidence and protected unit pricing.
-- Additive only. Existing units stay pool_access = 'unknown' and existing rate rows
-- stay rate_origin = 'legacy'. Property identity remains catalog.places; units remain
-- catalog.accommodation_units, so one resort can hold rooms and private-pool villas.

-- ---------------------------------------------------------------------------
-- Unit facts. Null means unknown.
-- ---------------------------------------------------------------------------
alter table catalog.accommodation_units
  add column if not exists bedrooms smallint null,
  add column if not exists bathrooms numeric(4, 1) null,
  add column if not exists view_type text null,
  add column if not exists included_services text[] null,
  add column if not exists pool_access text not null default 'unknown',
  add column if not exists exact_unit_evidence_id uuid null,
  add column if not exists pool_evidence_id uuid null;

alter table catalog.accommodation_units
  drop constraint if exists accommodation_units_bedrooms_range,
  add constraint accommodation_units_bedrooms_range
    check (bedrooms is null or (bedrooms >= 0 and bedrooms <= 50)),
  drop constraint if exists accommodation_units_bathrooms_range,
  add constraint accommodation_units_bathrooms_range
    check (bathrooms is null or (bathrooms >= 0 and bathrooms <= 50)),
  drop constraint if exists accommodation_units_pool_access_known,
  add constraint accommodation_units_pool_access_known
    check (pool_access in ('unknown', 'none', 'shared_only', 'private_exclusive'));

-- ---------------------------------------------------------------------------
-- Append-only, field-level evidence for one unit.
-- ---------------------------------------------------------------------------
create table if not exists catalog.accommodation_unit_evidence (
  id uuid primary key default gen_random_uuid(),
  accommodation_unit_id uuid not null references catalog.accommodation_units(id) on delete restrict,
  field_key text not null,
  claimed_value jsonb null,
  evidence_state text not null,
  source_type text not null,
  source_url text null,
  source_ref text null,
  retrieved_on date null,
  verified_at date null,
  verified_by uuid null,
  notes text null,
  created_at timestamptz not null default now(),
  created_by uuid null,
  constraint accommodation_unit_evidence_field check (field_key in (
    'exact_unit_identity', 'pool_access', 'bedrooms', 'bathrooms',
    'occupancy', 'view_type', 'included_services'
  )),
  constraint accommodation_unit_evidence_state check (
    evidence_state in ('claimed', 'verified', 'rejected')
  ),
  constraint accommodation_unit_evidence_source_type check (source_type in (
    'official_website', 'supplier_listing', 'booking_platform',
    'direct_confirmation', 'site_inspection', 'manual_research', 'other'
  )),
  constraint accommodation_unit_evidence_has_source check (
    source_url is not null or source_ref is not null
  ),
  constraint accommodation_unit_evidence_verified_dated check (
    evidence_state <> 'verified'
    or (retrieved_on is not null and verified_at is not null and claimed_value is not null)
  ),
  constraint accommodation_unit_evidence_pool_value check (
    field_key <> 'pool_access'
    or claimed_value is null
    or claimed_value ->> 'poolAccess' in ('none', 'shared_only', 'private_exclusive')
  )
);

create index if not exists idx_accommodation_unit_evidence_unit
  on catalog.accommodation_unit_evidence (accommodation_unit_id, field_key, created_at desc);

create or replace function catalog.forbid_accommodation_unit_evidence_mutation()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
begin
  raise exception 'accommodation unit evidence is append-only; record new evidence instead'
    using errcode = 'read_only_sql_transaction';
end;
$$;

drop trigger if exists accommodation_unit_evidence_append_only on catalog.accommodation_unit_evidence;
create trigger accommodation_unit_evidence_append_only
  before update or delete on catalog.accommodation_unit_evidence
  for each row execute function catalog.forbid_accommodation_unit_evidence_mutation();

alter table catalog.accommodation_units
  drop constraint if exists accommodation_units_exact_unit_evidence_fk,
  add constraint accommodation_units_exact_unit_evidence_fk
    foreign key (exact_unit_evidence_id)
    references catalog.accommodation_unit_evidence(id) on delete restrict,
  drop constraint if exists accommodation_units_pool_evidence_fk,
  add constraint accommodation_units_pool_evidence_fk
    foreign key (pool_evidence_id)
    references catalog.accommodation_unit_evidence(id) on delete restrict;

-- A known pool value or an exact-unit link needs verified evidence for this same unit.
create or replace function catalog.enforce_accommodation_unit_evidence()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
declare
  ev catalog.accommodation_unit_evidence%rowtype;
begin
  if new.pool_access <> 'unknown' then
    if new.pool_evidence_id is null then
      raise exception 'pool_access % requires verified pool evidence', new.pool_access
        using errcode = 'check_violation';
    end if;
    select * into ev from catalog.accommodation_unit_evidence where id = new.pool_evidence_id;
    if ev.id is null
       or ev.accommodation_unit_id <> new.id
       or ev.field_key <> 'pool_access'
       or ev.evidence_state <> 'verified'
       or ev.claimed_value ->> 'poolAccess' is distinct from new.pool_access
    then
      raise exception 'pool evidence must be verified pool_access evidence for this unit with the same value'
        using errcode = 'check_violation';
    end if;
  elsif new.pool_evidence_id is not null then
    raise exception 'pool evidence cannot be linked while pool_access is unknown'
      using errcode = 'check_violation';
  end if;

  if new.exact_unit_evidence_id is not null then
    select * into ev from catalog.accommodation_unit_evidence where id = new.exact_unit_evidence_id;
    if ev.id is null
       or ev.accommodation_unit_id <> new.id
       or ev.field_key <> 'exact_unit_identity'
       or ev.evidence_state <> 'verified'
    then
      raise exception 'exact unit evidence must be verified exact_unit_identity evidence for this unit'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists accommodation_units_enforce_evidence on catalog.accommodation_units;
create trigger accommodation_units_enforce_evidence
  before insert or update of pool_access, pool_evidence_id, exact_unit_evidence_id, id
  on catalog.accommodation_units
  for each row execute function catalog.enforce_accommodation_unit_evidence();

-- Only a whole unit with verified exact identity and a verified exclusive pool qualifies.
create or replace function pricing.unit_is_verified_private_pool_villa(p_unit_id uuid)
returns boolean
language sql
stable
set search_path = catalog, pg_temp
as $$
  select coalesce((
    select u.is_active
      and u.unit_kind = 'whole_unit'
      and u.pool_access = 'private_exclusive'
      and u.pool_evidence_id is not null
      and u.exact_unit_evidence_id is not null
    from catalog.accommodation_units u
    where u.id = p_unit_id
  ), false);
$$;

-- ---------------------------------------------------------------------------
-- Rate origin and manual override metadata.
-- ---------------------------------------------------------------------------
alter table pricing.offer_rate_versions
  add column if not exists rate_origin text not null default 'legacy',
  add column if not exists override_reason text null,
  add column if not exists approved_by uuid null,
  add column if not exists approved_at timestamptz null;

alter table pricing.offer_rate_versions
  drop constraint if exists offer_rate_versions_rate_origin_known,
  add constraint offer_rate_versions_rate_origin_known check (rate_origin in (
    'legacy', 'automated_observation', 'research_import', 'estimate',
    'manual_override', 'supplier_confirmed'
  )),
  drop constraint if exists offer_rate_versions_manual_override_approved,
  add constraint offer_rate_versions_manual_override_approved check (
    rate_origin <> 'manual_override'
    or (
      amount is not null
      and amount_kind <> 'unknown'
      and verification_status in ('manual_verified', 'rejected')
      and approved_at is not null
      and override_reason is not null
    )
  ),
  drop constraint if exists offer_rate_versions_supplier_confirmed_sourced,
  add constraint offer_rate_versions_supplier_confirmed_sourced check (
    rate_origin <> 'supplier_confirmed'
    or (
      amount_kind = 'supplier_provided'
      and verified_at is not null
      and (source_ref is not null or source_url is not null)
    )
  ),
  drop constraint if exists offer_rate_versions_estimate_kind,
  add constraint offer_rate_versions_estimate_kind check (
    rate_origin <> 'estimate'
    or amount_kind in ('sampled_estimate', 'modelled_estimate')
  );

-- An approved manual override keeps its window, status and provenance unless staff
-- release it in the same transaction with pricing.manual_override_release = 'on'.
create or replace function pricing.protect_manual_override_rate()
returns trigger
language plpgsql
set search_path = pricing, pg_temp
as $$
declare
  released boolean := coalesce(current_setting('pricing.manual_override_release', true), '') = 'on';
begin
  if tg_op = 'DELETE' then
    if old.rate_origin = 'manual_override' and not released then
      raise exception 'approved manual price % cannot be deleted', old.id
        using errcode = 'read_only_sql_transaction';
    end if;
    return old;
  end if;

  if new.rate_origin is distinct from old.rate_origin
     or new.approved_at is distinct from old.approved_at
     or new.approved_by is distinct from old.approved_by
     or new.override_reason is distinct from old.override_reason
  then
    raise exception 'rate origin and approval fields are immutable; insert a new version'
      using errcode = 'read_only_sql_transaction';
  end if;

  if old.rate_origin = 'manual_override'
     and old.verification_status = 'manual_verified'
     and not released
     and (
       new.effective_from is distinct from old.effective_from
       or new.effective_until is distinct from old.effective_until
       or new.verification_status is distinct from old.verification_status
     )
  then
    raise exception 'approved manual price % is protected', old.id
      using errcode = 'read_only_sql_transaction';
  end if;
  return new;
end;
$$;

drop trigger if exists offer_rate_versions_protect_manual_override on pricing.offer_rate_versions;
create trigger offer_rate_versions_protect_manual_override
  before update or delete on pricing.offer_rate_versions
  for each row execute function pricing.protect_manual_override_rate();

-- Non-manual unit price writes. A null amount never clears a price. An overlapping,
-- approved manual price is kept and the incoming value is reported, not applied.
create or replace function pricing.record_offer_rate(
  p_offer_id uuid,
  p_rate_origin text,
  p_price_component text,
  p_party_basis pricing.party_basis,
  p_occupancy_code text,
  p_price_unit pricing.price_unit,
  p_amount_kind pricing.rate_amount_kind,
  p_amount numeric,
  p_currency char(3),
  p_tax_inclusion pricing.tax_inclusion,
  p_effective_from date,
  p_effective_until date default null,
  p_source_ref text default null,
  p_source_url text default null,
  p_verified_at date default null,
  p_source_evidence jsonb default null,
  p_created_by uuid default null
)
returns table (outcome text, rate_version_id uuid)
language plpgsql
set search_path = pricing, pg_temp
as $$
declare
  v_range daterange := pricing.half_open_daterange(p_effective_from, p_effective_until);
  v_manual uuid;
  v_same uuid;
  v_next integer;
  v_id uuid;
  r pricing.offer_rate_versions%rowtype;
begin
  if p_rate_origin not in ('automated_observation', 'research_import', 'estimate', 'supplier_confirmed') then
    raise exception 'record_offer_rate does not write % prices', p_rate_origin
      using errcode = 'check_violation';
  end if;
  if p_amount is null and p_amount_kind is distinct from 'explicit_free' then
    return query select 'skipped_null_amount'::text, null::uuid;
    return;
  end if;
  if p_effective_until is not null and p_effective_until <= p_effective_from then
    raise exception 'effective window must be non-empty' using errcode = 'check_violation';
  end if;

  perform 1 from pricing.offers where id = p_offer_id for update;
  if not found then
    raise exception 'offer % not found', p_offer_id using errcode = 'foreign_key_violation';
  end if;

  select o.id into v_manual
  from pricing.offer_rate_versions o
  where o.offer_id = p_offer_id
    and o.price_component = p_price_component
    and o.party_basis = p_party_basis
    and o.occupancy_code = p_occupancy_code
    and o.rate_origin = 'manual_override'
    and o.verification_status = 'manual_verified'
    and pricing.half_open_daterange(o.effective_from, o.effective_until) && v_range
  order by o.version_no desc
  limit 1;
  if v_manual is not null then
    return query select 'preserved_manual_override'::text, v_manual;
    return;
  end if;

  select o.id into v_same
  from pricing.offer_rate_versions o
  where o.offer_id = p_offer_id
    and o.price_component = p_price_component
    and o.party_basis = p_party_basis
    and o.occupancy_code = p_occupancy_code
    and o.rate_origin = p_rate_origin
    and o.effective_from = p_effective_from
    and o.effective_until is not distinct from p_effective_until
    and o.amount is not distinct from p_amount
    and o.amount_kind = p_amount_kind
    and o.currency = p_currency
    and o.price_unit = p_price_unit
    and o.tax_inclusion = p_tax_inclusion
    and o.verification_status is distinct from 'rejected'
  limit 1;
  if v_same is not null then
    return query select 'unchanged'::text, v_same;
    return;
  end if;

  select coalesce(max(o.version_no), 0) + 1 into v_next
  from pricing.offer_rate_versions o
  where o.offer_id = p_offer_id
    and o.price_component = p_price_component
    and o.party_basis = p_party_basis
    and o.occupancy_code = p_occupancy_code;

  -- Trim overlapping non-manual rows. A tail after the new window is kept as a
  -- copied continuation, so history and later dates are not lost.
  for r in
    select o.*
    from pricing.offer_rate_versions o
    where o.offer_id = p_offer_id
      and o.price_component = p_price_component
      and o.party_basis = p_party_basis
      and o.occupancy_code = p_occupancy_code
      and pricing.half_open_daterange(o.effective_from, o.effective_until) && v_range
    order by o.effective_from
    for update
  loop
    update pricing.offer_rate_versions
      set effective_until = greatest(r.effective_from, p_effective_from)
      where id = r.id;
    if p_effective_until is not null
       and (r.effective_until is null or r.effective_until > p_effective_until)
    then
      insert into pricing.offer_rate_versions (
        offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
        amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
        source_ref, source_url, methodology, verified_at, verification_status,
        supplier_cost_amount, supplier_cost_currency, source_evidence, price_record_id,
        created_by, rate_origin
      ) values (
        r.offer_id, v_next, r.price_component, r.party_basis, r.occupancy_code, r.price_unit,
        r.amount_kind, r.amount, r.currency, r.tax_inclusion, p_effective_until, r.effective_until,
        r.source_ref, r.source_url, r.methodology, r.verified_at, r.verification_status,
        r.supplier_cost_amount, r.supplier_cost_currency, r.source_evidence, r.price_record_id,
        p_created_by, r.rate_origin
      );
      v_next := v_next + 1;
    end if;
  end loop;

  insert into pricing.offer_rate_versions (
    offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
    amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
    source_ref, source_url, verified_at, verification_status, source_evidence,
    created_by, rate_origin
  ) values (
    p_offer_id, v_next, p_price_component, p_party_basis, p_occupancy_code, p_price_unit,
    p_amount_kind, p_amount, p_currency, p_tax_inclusion, p_effective_from, p_effective_until,
    p_source_ref, p_source_url, p_verified_at,
    case when p_rate_origin = 'supplier_confirmed' then 'manual_verified' else 'unverified' end,
    p_source_evidence, p_created_by, p_rate_origin
  )
  returning id into v_id;

  return query select 'inserted'::text, v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table catalog.accommodation_unit_evidence enable row level security;
alter table catalog.accommodation_unit_evidence force row level security;

drop policy if exists accommodation_unit_evidence_staff_read on catalog.accommodation_unit_evidence;
create policy accommodation_unit_evidence_staff_read on catalog.accommodation_unit_evidence
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

revoke all on catalog.accommodation_unit_evidence from public, helm_anon;
revoke insert, update, delete on catalog.accommodation_unit_evidence from helm_authenticated;
grant select on catalog.accommodation_unit_evidence to helm_authenticated;

grant execute on function pricing.unit_is_verified_private_pool_villa(uuid) to helm_authenticated;
revoke all on function pricing.record_offer_rate(
  uuid, text, text, pricing.party_basis, text, pricing.price_unit, pricing.rate_amount_kind,
  numeric, char, pricing.tax_inclusion, date, date, text, text, date, jsonb, uuid
) from public;
