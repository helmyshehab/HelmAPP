-- Staff workflows for exact-unit pricing: approve and release unit-scoped manual
-- price overrides, and route automated unit rates through one window trimmer.
-- Additive. A released override keeps its id, amount, currency, dates and approval;
-- it becomes `rejected` with release metadata and stops occupying its window.

-- ---------------------------------------------------------------------------
-- Release metadata
-- ---------------------------------------------------------------------------
alter table pricing.offer_rate_versions
  add column if not exists released_at timestamptz null,
  add column if not exists released_by uuid null,
  add column if not exists release_reason text null;

alter table pricing.offer_rate_versions
  drop constraint if exists offer_rate_versions_release_recorded,
  add constraint offer_rate_versions_release_recorded check (
    (released_at is null and released_by is null and release_reason is null)
    or (
      rate_origin = 'manual_override'
      and verification_status = 'rejected'
      and released_at is not null
      and released_by is not null
      and release_reason is not null
    )
  ),
  drop constraint if exists offer_rate_versions_rejected_override_released,
  add constraint offer_rate_versions_rejected_override_released check (
    rate_origin <> 'manual_override'
    or verification_status <> 'rejected'
    or released_at is not null
  );

-- Rejected rows are never selected by pricing.select_offer_rate, so they no longer
-- occupy a window. This lets a released override keep its original dates.
alter table pricing.offer_rate_versions
  drop constraint if exists offer_rate_versions_no_overlap;

alter table pricing.offer_rate_versions
  add constraint offer_rate_versions_no_overlap
  exclude using gist (
    offer_id with =,
    price_component with =,
    (pricing.party_basis_text(party_basis)) with =,
    occupancy_code with =,
    (pricing.half_open_daterange(effective_from, effective_until)) with &&
  ) where (verification_status <> 'rejected');

-- ---------------------------------------------------------------------------
-- Manual override protection, including released overrides
-- ---------------------------------------------------------------------------
create or replace function pricing.protect_manual_override_rate()
returns trigger
language plpgsql
set search_path = pricing, pg_temp
as $$
declare
  released boolean := coalesce(current_setting('pricing.manual_override_release', true), '') = 'on';
begin
  if tg_op = 'DELETE' then
    if old.rate_origin = 'manual_override' then
      raise exception 'manual price % cannot be deleted; release it instead', old.id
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

  if new.released_at is distinct from old.released_at
     or new.released_by is distinct from old.released_by
     or new.release_reason is distinct from old.release_reason
  then
    if old.released_at is not null or not released then
      raise exception 'manual price release fields are set only by the release workflow'
        using errcode = 'read_only_sql_transaction';
    end if;
  end if;

  if old.rate_origin = 'manual_override'
     and (old.released_at is not null or not released)
     and (
       new.effective_from is distinct from old.effective_from
       or new.effective_until is distinct from old.effective_until
       or new.verification_status is distinct from old.verification_status
     )
  then
    raise exception 'manual price % is protected', old.id
      using errcode = 'read_only_sql_transaction';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Shared window trimmer. Callers lock the offer and rule out an overlapping,
-- approved manual price first. Returns the next free version number.
-- ---------------------------------------------------------------------------
create or replace function pricing.trim_offer_rate_window(
  p_offer_id uuid,
  p_price_component text,
  p_party_basis pricing.party_basis,
  p_occupancy_code text,
  p_effective_from date,
  p_effective_until date,
  p_created_by uuid,
  p_next_version integer
)
returns integer
language plpgsql
set search_path = pricing, pg_temp
as $$
declare
  v_range daterange := pricing.half_open_daterange(p_effective_from, p_effective_until);
  v_next integer := p_next_version;
  r pricing.offer_rate_versions%rowtype;
begin
  for r in
    select o.*
    from pricing.offer_rate_versions o
    where o.offer_id = p_offer_id
      and o.price_component = p_price_component
      and o.party_basis = p_party_basis
      and o.occupancy_code = p_occupancy_code
      and o.verification_status <> 'rejected'
      and pricing.half_open_daterange(o.effective_from, o.effective_until) && v_range
    order by o.effective_from
    for update
  loop
    if r.rate_origin = 'manual_override' then
      raise exception 'approved manual price % overlaps this window', r.id
        using errcode = 'exclusion_violation';
    end if;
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
  return v_next;
end;
$$;

create or replace function pricing.next_offer_rate_version(
  p_offer_id uuid,
  p_price_component text,
  p_party_basis pricing.party_basis,
  p_occupancy_code text
)
returns integer
language sql
stable
set search_path = pricing, pg_temp
as $$
  select coalesce(max(o.version_no), 0) + 1
  from pricing.offer_rate_versions o
  where o.offer_id = p_offer_id
    and o.price_component = p_price_component
    and o.party_basis = p_party_basis
    and o.occupancy_code = p_occupancy_code;
$$;

-- ---------------------------------------------------------------------------
-- Automated unit rate writes (same contract as before, shared trimmer)
-- ---------------------------------------------------------------------------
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

  v_next := pricing.next_offer_rate_version(p_offer_id, p_price_component, p_party_basis, p_occupancy_code);
  v_next := pricing.trim_offer_rate_window(
    p_offer_id, p_price_component, p_party_basis, p_occupancy_code,
    p_effective_from, p_effective_until, p_created_by, v_next
  );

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
-- Approve a unit-scoped manual override
-- ---------------------------------------------------------------------------
create or replace function pricing.approve_manual_override(
  p_accommodation_unit_id uuid,
  p_offer_id uuid,
  p_price_component text,
  p_party_basis pricing.party_basis,
  p_occupancy_code text,
  p_price_unit pricing.price_unit,
  p_amount_kind pricing.rate_amount_kind,
  p_amount numeric,
  p_currency char(3),
  p_tax_inclusion pricing.tax_inclusion,
  p_effective_from date,
  p_effective_until date,
  p_reason text,
  p_approved_by uuid,
  p_source_ref text default null,
  p_source_url text default null
)
returns table (rate_version_id uuid, version_no integer, superseded jsonb)
language plpgsql
set search_path = pricing, pg_temp
as $$
declare
  v_range daterange;
  v_offer record;
  v_superseded jsonb;
  v_next integer;
  v_id uuid;
begin
  if p_approved_by is null or coalesce(btrim(p_reason), '') = '' then
    raise exception 'manual price approval requires an approver and a reason'
      using errcode = 'check_violation';
  end if;
  if p_amount is null or p_amount_kind = 'unknown' then
    raise exception 'manual price approval requires a known amount'
      using errcode = 'check_violation';
  end if;
  if p_effective_until is not null and p_effective_until <= p_effective_from then
    raise exception 'effective window must be non-empty' using errcode = 'check_violation';
  end if;
  v_range := pricing.half_open_daterange(p_effective_from, p_effective_until);

  select o.subject_kind, o.accommodation_unit_id into v_offer
  from pricing.offers o where o.id = p_offer_id for update;
  if not found then
    raise exception 'offer % not found', p_offer_id using errcode = 'no_data_found';
  end if;
  if v_offer.subject_kind <> 'accommodation_unit'
     or v_offer.accommodation_unit_id is distinct from p_accommodation_unit_id
  then
    raise exception 'offer does not belong to accommodation unit'
      using errcode = 'check_violation';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.id,
      'versionNo', o.version_no,
      'rateOrigin', o.rate_origin,
      'amount', o.amount::text,
      'currency', o.currency,
      'effectiveFrom', o.effective_from,
      'effectiveUntil', o.effective_until
    ) order by o.effective_from), '[]'::jsonb)
  into v_superseded
  from pricing.offer_rate_versions o
  where o.offer_id = p_offer_id
    and o.price_component = p_price_component
    and o.party_basis = p_party_basis
    and o.occupancy_code = p_occupancy_code
    and o.verification_status <> 'rejected'
    and pricing.half_open_daterange(o.effective_from, o.effective_until) && v_range;

  v_next := pricing.next_offer_rate_version(p_offer_id, p_price_component, p_party_basis, p_occupancy_code);
  v_next := pricing.trim_offer_rate_window(
    p_offer_id, p_price_component, p_party_basis, p_occupancy_code,
    p_effective_from, p_effective_until, p_approved_by, v_next
  );

  insert into pricing.offer_rate_versions (
    offer_id, version_no, price_component, party_basis, occupancy_code, price_unit,
    amount_kind, amount, currency, tax_inclusion, effective_from, effective_until,
    source_ref, source_url, verified_at, verification_status, created_by,
    rate_origin, override_reason, approved_by, approved_at
  ) values (
    p_offer_id, v_next, p_price_component, p_party_basis, p_occupancy_code, p_price_unit,
    p_amount_kind, p_amount, p_currency, p_tax_inclusion, p_effective_from, p_effective_until,
    p_source_ref, p_source_url, current_date, 'manual_verified', p_approved_by,
    'manual_override', btrim(p_reason), p_approved_by, now()
  )
  returning id into v_id;

  return query select v_id, v_next, v_superseded;
end;
$$;

-- ---------------------------------------------------------------------------
-- Release an approved override. The release flag is set and cleared here only.
-- ---------------------------------------------------------------------------
create or replace function pricing.release_manual_override(
  p_accommodation_unit_id uuid,
  p_offer_id uuid,
  p_rate_version_id uuid,
  p_reason text,
  p_released_by uuid
)
returns setof pricing.offer_rate_versions
language plpgsql
set search_path = pricing, pg_temp
as $$
declare
  r pricing.offer_rate_versions%rowtype;
begin
  if p_released_by is null or coalesce(btrim(p_reason), '') = '' then
    raise exception 'manual price release requires an actor and a reason'
      using errcode = 'check_violation';
  end if;

  perform 1 from pricing.offers o
  where o.id = p_offer_id
    and o.subject_kind = 'accommodation_unit'
    and o.accommodation_unit_id = p_accommodation_unit_id
  for update;
  if not found then
    raise exception 'offer does not belong to accommodation unit'
      using errcode = 'no_data_found';
  end if;

  select * into r from pricing.offer_rate_versions
  where id = p_rate_version_id and offer_id = p_offer_id
  for update;
  if r.id is null or r.rate_origin <> 'manual_override' then
    raise exception 'manual price % not found for this offer', p_rate_version_id
      using errcode = 'no_data_found';
  end if;
  if r.released_at is not null or r.verification_status <> 'manual_verified' then
    raise exception 'manual price % is already released', p_rate_version_id
      using errcode = 'unique_violation';
  end if;

  perform set_config('pricing.manual_override_release', 'on', true);
  update pricing.offer_rate_versions
    set verification_status = 'rejected',
        released_at = now(),
        released_by = p_released_by,
        release_reason = btrim(p_reason)
    where id = r.id
    returning * into r;
  perform set_config('pricing.manual_override_release', 'off', true);

  return next r;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access: backend-owned functions only
-- ---------------------------------------------------------------------------
revoke all on function pricing.trim_offer_rate_window(
  uuid, text, pricing.party_basis, text, date, date, uuid, integer
) from public;
revoke all on function pricing.next_offer_rate_version(
  uuid, text, pricing.party_basis, text
) from public;
revoke all on function pricing.record_offer_rate(
  uuid, text, text, pricing.party_basis, text, pricing.price_unit, pricing.rate_amount_kind,
  numeric, char, pricing.tax_inclusion, date, date, text, text, date, jsonb, uuid
) from public;
revoke all on function pricing.approve_manual_override(
  uuid, uuid, text, pricing.party_basis, text, pricing.price_unit, pricing.rate_amount_kind,
  numeric, char, pricing.tax_inclusion, date, date, text, uuid, text, text
) from public;
revoke all on function pricing.release_manual_override(uuid, uuid, uuid, text, uuid) from public;
