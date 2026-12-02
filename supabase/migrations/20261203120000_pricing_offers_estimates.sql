-- HELM Prompt 2 — Offers, monthly accommodation rates, deterministic estimates
-- Additive only. Preserves Bali demo quotes/checkout and leaves #97 demo rates untouched.
-- Overlap rule: half-open [effective_from, effective_until); empty [d,d) is closed.
-- Concurrent non-overlap is enforced by GiST EXCLUDE constraints (not only locks).
-- Selection prefers highest version_no, then latest created_at.

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type pricing.unit_kind as enum ('room', 'whole_unit');
exception when duplicate_object then null; end $$;

do $$ begin
  create type pricing.offer_subject_kind as enum ('experience', 'accommodation_unit');
exception when duplicate_object then null; end $$;

do $$ begin
  create type pricing.price_unit as enum (
    'per_night',
    'per_person',
    'per_group',
    'per_stay',
    'flat'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type pricing.party_basis as enum ('adult', 'child', 'group', 'unit');
exception when duplicate_object then null; end $$;

do $$ begin
  create type pricing.rate_amount_kind as enum (
    'supplier_provided',
    'sampled_estimate',
    'modelled_estimate',
    'explicit_free',
    'unknown'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type pricing.availability_status as enum (
    'unknown',
    'available',
    'unavailable'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type pricing.tax_inclusion as enum (
    'inclusive',
    'exclusive',
    'unknown'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type pricing.rounding_mode as enum (
    'half_up',
    'half_even',
    'floor',
    'ceil'
  );
exception when duplicate_object then null; end $$;

-- Immutable helpers for GiST exclude expressions.
create or replace function pricing.half_open_daterange(p_from date, p_until date)
returns daterange
language sql
immutable
parallel safe
as $$
  select daterange(p_from, coalesce(p_until, 'infinity'::date), '[)');
$$;

create or replace function pricing.party_basis_text(p pricing.party_basis)
returns text language sql immutable parallel safe strict as $$ select p::text $$;

create or replace function pricing.price_unit_text(p pricing.price_unit)
returns text language sql immutable parallel safe strict as $$ select p::text $$;

create or replace function pricing.rate_amount_kind_text(p pricing.rate_amount_kind)
returns text language sql immutable parallel safe strict as $$ select p::text $$;

-- ---------------------------------------------------------------------------
-- Accommodation units (rooms / rentable units owned by a place)
-- ---------------------------------------------------------------------------
create table if not exists catalog.accommodation_units (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references catalog.places(id) on delete restrict,
  slug text not null,
  name_en text not null,
  name_ar text not null,
  unit_kind pricing.unit_kind not null,
  max_occupancy smallint not null check (max_occupancy >= 1 and max_occupancy <= 50),
  max_adults smallint not null check (max_adults >= 1 and max_adults <= 50),
  max_children smallint not null default 0 check (max_children >= 0 and max_children <= 50),
  content_revision integer not null default 1
    constraint accommodation_units_content_revision_positive check (content_revision >= 1),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accommodation_units_place_slug_unique unique (place_id, slug),
  constraint accommodation_units_adults_within_occupancy check (max_adults <= max_occupancy),
  constraint accommodation_units_children_nonneg check (max_children <= max_occupancy)
);

create index if not exists idx_accommodation_units_place
  on catalog.accommodation_units (place_id) where is_active;

drop trigger if exists accommodation_units_set_updated_at on catalog.accommodation_units;
create trigger accommodation_units_set_updated_at
  before update on catalog.accommodation_units
  for each row execute function ops.set_updated_at();

create or replace function catalog.enforce_accommodation_unit_parent()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
declare
  place_category catalog.place_category;
begin
  select category into place_category from catalog.places where id = new.place_id;
  if place_category is null then
    raise exception 'accommodation unit place_id not found'
      using errcode = 'foreign_key_violation';
  end if;
  if place_category is distinct from 'accommodation' then
    raise exception 'accommodation unit parent must be an accommodation place'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists accommodation_units_enforce_parent on catalog.accommodation_units;
create trigger accommodation_units_enforce_parent
  before insert or update of place_id on catalog.accommodation_units
  for each row execute function catalog.enforce_accommodation_unit_parent();

-- ---------------------------------------------------------------------------
-- Suppliers (minimal)
-- ---------------------------------------------------------------------------
create table if not exists pricing.suppliers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name_en text not null,
  name_ar text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists suppliers_set_updated_at on pricing.suppliers;
create trigger suppliers_set_updated_at
  before update on pricing.suppliers
  for each row execute function ops.set_updated_at();

-- ---------------------------------------------------------------------------
-- Offers (experience or accommodation_unit — exclusive parent)
-- ---------------------------------------------------------------------------
create table if not exists pricing.offers (
  id uuid primary key default gen_random_uuid(),
  subject_kind pricing.offer_subject_kind not null,
  experience_id uuid null references catalog.experiences(id) on delete restrict,
  accommodation_unit_id uuid null references catalog.accommodation_units(id) on delete restrict,
  supplier_id uuid null references pricing.suppliers(id) on delete restrict,
  code text not null,
  name_en text not null,
  name_ar text,
  availability_status pricing.availability_status not null default 'unknown',
  availability_notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offers_exclusive_subject check (
    (
      subject_kind = 'experience'
      and experience_id is not null
      and accommodation_unit_id is null
    ) or (
      subject_kind = 'accommodation_unit'
      and accommodation_unit_id is not null
      and experience_id is null
    )
  ),
  constraint offers_experience_code_unique unique (experience_id, code),
  constraint offers_unit_code_unique unique (accommodation_unit_id, code)
);

create index if not exists idx_offers_experience
  on pricing.offers (experience_id) where experience_id is not null and is_active;
create index if not exists idx_offers_unit
  on pricing.offers (accommodation_unit_id) where accommodation_unit_id is not null and is_active;

drop trigger if exists offers_set_updated_at on pricing.offers;
create trigger offers_set_updated_at
  before update on pricing.offers
  for each row execute function ops.set_updated_at();

-- ---------------------------------------------------------------------------
-- Offer rate versions
-- ---------------------------------------------------------------------------
create table if not exists pricing.offer_rate_versions (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references pricing.offers(id) on delete restrict,
  version_no integer not null check (version_no >= 1),
  price_component text not null default 'base'
    check (price_component in ('base', 'cleaning_fee', 'mandatory_fee', 'transport')),
  party_basis pricing.party_basis not null default 'unit',
  occupancy_code text not null default 'any',
  price_unit pricing.price_unit not null,
  amount_kind pricing.rate_amount_kind not null,
  -- null amount only when amount_kind = unknown; explicit_free requires 0
  amount numeric(18, 6) null,
  currency char(3) not null references pricing.currencies(code),
  tax_inclusion pricing.tax_inclusion not null default 'unknown',
  effective_from date not null,
  effective_until date null, -- null = open-ended; half-open [from, until)
  source_ref text,
  source_url text,
  methodology text,
  verified_at date,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'manual_verified', 'stale', 'rejected')),
  -- Staff-only supplier cost evidence (never public)
  supplier_cost_amount numeric(18, 6) null,
  supplier_cost_currency char(3) null references pricing.currencies(code),
  source_evidence jsonb null,
  price_record_id uuid null references pricing.price_records(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid null,
  constraint offer_rate_versions_offer_version_unique unique (offer_id, version_no, price_component, party_basis, occupancy_code),
  -- until = from yields empty half-open range (closed/superseded same day).
  constraint offer_rate_versions_window_valid
    check (effective_until is null or effective_until >= effective_from),
  constraint offer_rate_versions_amount_matches_kind check (
    (amount_kind = 'unknown' and amount is null)
    or (amount_kind = 'explicit_free' and amount = 0)
    or (amount_kind in ('supplier_provided', 'sampled_estimate', 'modelled_estimate') and amount is not null and amount >= 0)
  ),
  constraint offer_rate_versions_supplier_cost_pair check (
    (supplier_cost_amount is null and supplier_cost_currency is null)
    or (supplier_cost_amount is not null and supplier_cost_currency is not null)
  )
);

create index if not exists idx_offer_rate_versions_lookup
  on pricing.offer_rate_versions (offer_id, price_component, party_basis, occupancy_code, effective_from desc);

-- GiST EXCLUDE enforces non-overlap across concurrent transactions (REPEATABLE READ).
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
  );

-- Parent lock reduces conflict latency; EXCLUDE is the correctness authority.
create or replace function pricing.lock_offer_for_rate_write()
returns trigger
language plpgsql
set search_path = pricing, pg_temp
as $$
begin
  perform 1 from pricing.offers where id = new.offer_id for update;
  if not found then
    raise exception 'offer % not found for rate write', new.offer_id
      using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists offer_rate_versions_lock_offer on pricing.offer_rate_versions;
drop trigger if exists offer_rate_versions_no_overlap on pricing.offer_rate_versions;
create trigger offer_rate_versions_lock_offer
  before insert or update of offer_id, effective_from, effective_until,
    price_component, party_basis, occupancy_code
  on pricing.offer_rate_versions
  for each row execute function pricing.lock_offer_for_rate_write();

-- Rate amounts are immutable after insert; supersede with a new version.
create or replace function pricing.forbid_offer_rate_amount_mutation()
returns trigger
language plpgsql
set search_path = pricing, pg_temp
as $$
begin
  if new.amount is distinct from old.amount
     or new.amount_kind is distinct from old.amount_kind
     or new.currency is distinct from old.currency
     or new.price_unit is distinct from old.price_unit
     or new.party_basis is distinct from old.party_basis
     or new.price_component is distinct from old.price_component
     or new.occupancy_code is distinct from old.occupancy_code
     or new.supplier_cost_amount is distinct from old.supplier_cost_amount
     or new.source_evidence is distinct from old.source_evidence
  then
    raise exception 'offer_rate_versions pricing fields are immutable; insert a new version'
      using errcode = 'read_only_sql_transaction';
  end if;
  return new;
end;
$$;

drop trigger if exists offer_rate_versions_immutable_amounts on pricing.offer_rate_versions;
create trigger offer_rate_versions_immutable_amounts
  before update on pricing.offer_rate_versions
  for each row execute function pricing.forbid_offer_rate_amount_mutation();

-- Select the applicable rate under the approved overlap/selection rule.
create or replace function pricing.select_offer_rate(
  p_offer_id uuid,
  p_on_date date,
  p_price_component text default 'base',
  p_party_basis pricing.party_basis default 'unit',
  p_occupancy_code text default 'any'
)
returns pricing.offer_rate_versions
language sql
stable
set search_path = pricing, pg_temp
as $$
  select r.*
  from pricing.offer_rate_versions r
  where r.offer_id = p_offer_id
    and r.price_component = p_price_component
    and r.party_basis = p_party_basis
    and r.occupancy_code = p_occupancy_code
    and r.effective_from <= p_on_date
    and (r.effective_until is null or r.effective_until > p_on_date)
    and r.verification_status is distinct from 'rejected'
  order by r.version_no desc, r.created_at desc
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Comparable rate observations (accommodation)
-- ---------------------------------------------------------------------------
create table if not exists pricing.rate_observations (
  id uuid primary key default gen_random_uuid(),
  accommodation_unit_id uuid not null references catalog.accommodation_units(id) on delete restrict,
  observed_on date not null,
  year_month date not null, -- first day of month
  occupancy_code text not null,
  price_unit pricing.price_unit not null default 'per_night',
  amount numeric(18, 6) not null check (amount >= 0),
  currency char(3) not null references pricing.currencies(code),
  tax_inclusion pricing.tax_inclusion not null default 'unknown',
  is_comparable boolean not null default true,
  noncomparable_reason text,
  source_ref text,
  source_url text,
  verified_at date,
  price_record_id uuid null references pricing.price_records(id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid null,
  constraint rate_observations_year_month_aligned
    check (year_month = date_trunc('month', observed_on)::date),
  constraint rate_observations_noncomparable_reason check (
    (is_comparable = true and noncomparable_reason is null)
    or (is_comparable = false and noncomparable_reason is not null)
  )
);

create index if not exists idx_rate_observations_unit_month
  on pricing.rate_observations (accommodation_unit_id, year_month, currency, occupancy_code, price_unit)
  where is_comparable;

-- ---------------------------------------------------------------------------
-- Monthly accommodation profiles (versioned)
-- ---------------------------------------------------------------------------
create table if not exists pricing.monthly_accommodation_profiles (
  id uuid primary key default gen_random_uuid(),
  accommodation_unit_id uuid not null references catalog.accommodation_units(id) on delete restrict,
  year_month date not null, -- first day of month
  occupancy_code text not null,
  price_unit pricing.price_unit not null default 'per_night',
  currency char(3) not null references pricing.currencies(code),
  profile_kind pricing.rate_amount_kind not null
    check (profile_kind in ('sampled_estimate', 'modelled_estimate', 'supplier_provided')),
  version_no integer not null check (version_no >= 1),
  amount_min numeric(18, 6) null,
  amount_mean numeric(18, 6) null,
  amount_max numeric(18, 6) null,
  sample_count integer not null default 0 check (sample_count >= 0),
  observation_fingerprint text not null default '',
  tax_inclusion pricing.tax_inclusion not null default 'unknown',
  mandatory_cleaning_fee numeric(18, 6) null check (mandatory_cleaning_fee is null or mandatory_cleaning_fee >= 0),
  cleaning_fee_currency char(3) null references pricing.currencies(code),
  effective_from date not null,
  effective_until date null,
  source_ref text,
  methodology text,
  verified_at date,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'manual_verified', 'stale', 'rejected')),
  created_at timestamptz not null default now(),
  created_by uuid null,
  constraint monthly_profiles_month_first_day
    check (year_month = date_trunc('month', year_month)::date),
  -- until = from yields empty half-open range (same-day supersession).
  constraint monthly_profiles_window_valid
    check (effective_until is null or effective_until >= effective_from),
  constraint monthly_profiles_stats_order check (
    amount_min is null
    or amount_max is null
    or amount_min <= amount_max
  ),
  constraint monthly_profiles_mean_bounds check (
    amount_mean is null
    or (
      (amount_min is null or amount_mean >= amount_min)
      and (amount_max is null or amount_mean <= amount_max)
    )
  ),
  constraint monthly_profiles_cleaning_currency check (
    (mandatory_cleaning_fee is null and cleaning_fee_currency is null)
    or (mandatory_cleaning_fee is not null and cleaning_fee_currency is not null)
  ),
  constraint monthly_profiles_version_unique unique (
    accommodation_unit_id, year_month, occupancy_code, price_unit, currency, profile_kind, version_no
  )
);

create index if not exists idx_monthly_profiles_lookup
  on pricing.monthly_accommodation_profiles (
    accommodation_unit_id, year_month, occupancy_code, currency, profile_kind, version_no desc
  );

alter table pricing.monthly_accommodation_profiles
  drop constraint if exists monthly_profiles_no_overlap;

alter table pricing.monthly_accommodation_profiles
  add constraint monthly_profiles_no_overlap
  exclude using gist (
    accommodation_unit_id with =,
    year_month with =,
    occupancy_code with =,
    (pricing.price_unit_text(price_unit)) with =,
    currency with =,
    (pricing.rate_amount_kind_text(profile_kind)) with =,
    (pricing.half_open_daterange(effective_from, effective_until)) with &&
  );

create or replace function pricing.lock_unit_for_profile_write()
returns trigger
language plpgsql
set search_path = pricing, catalog, pg_temp
as $$
begin
  perform 1 from catalog.accommodation_units where id = new.accommodation_unit_id for update;
  if not found then
    raise exception 'accommodation unit % not found for profile write', new.accommodation_unit_id
      using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists monthly_profiles_lock_unit on pricing.monthly_accommodation_profiles;
drop trigger if exists monthly_profiles_no_overlap on pricing.monthly_accommodation_profiles;
create trigger monthly_profiles_lock_unit
  before insert or update of accommodation_unit_id, year_month, occupancy_code,
    price_unit, currency, profile_kind, effective_from, effective_until
  on pricing.monthly_accommodation_profiles
  for each row execute function pricing.lock_unit_for_profile_write();

-- Profile pricing basis is immutable; close window / verification only.
create or replace function pricing.forbid_monthly_profile_amount_mutation()
returns trigger
language plpgsql
set search_path = pricing, pg_temp
as $$
begin
  if new.amount_min is distinct from old.amount_min
     or new.amount_mean is distinct from old.amount_mean
     or new.amount_max is distinct from old.amount_max
     or new.sample_count is distinct from old.sample_count
     or new.observation_fingerprint is distinct from old.observation_fingerprint
     or new.mandatory_cleaning_fee is distinct from old.mandatory_cleaning_fee
     or new.cleaning_fee_currency is distinct from old.cleaning_fee_currency
     or new.price_unit is distinct from old.price_unit
     or new.currency is distinct from old.currency
     or new.profile_kind is distinct from old.profile_kind
  then
    raise exception 'monthly profile pricing fields are immutable; derive a new version'
      using errcode = 'read_only_sql_transaction';
  end if;
  return new;
end;
$$;

drop trigger if exists monthly_profiles_immutable_amounts on pricing.monthly_accommodation_profiles;
create trigger monthly_profiles_immutable_amounts
  before update on pricing.monthly_accommodation_profiles
  for each row execute function pricing.forbid_monthly_profile_amount_mutation();

-- Derive a sampled monthly profile from comparable observations.
-- Unchanged inputs are idempotent; changed observations create a new same-day revision.
drop function if exists pricing.derive_sampled_monthly_profile(uuid, date, text, char, pricing.price_unit, uuid);
create or replace function pricing.derive_sampled_monthly_profile(
  p_unit_id uuid,
  p_year_month date,
  p_occupancy_code text,
  p_currency char(3),
  p_price_unit pricing.price_unit default 'per_night',
  p_created_by uuid default null,
  p_cleaning_fee numeric default null,
  p_cleaning_currency char(3) default null
)
returns pricing.monthly_accommodation_profiles
language plpgsql
set search_path = pricing, pg_temp
as $$
declare
  v_min numeric(18, 6);
  v_mean numeric(18, 6);
  v_max numeric(18, 6);
  v_count integer;
  v_fingerprint text;
  v_next_version integer;
  v_row pricing.monthly_accommodation_profiles;
  v_current pricing.monthly_accommodation_profiles;
  v_month date := date_trunc('month', p_year_month)::date;
  v_new_from date;
  v_clean_fee numeric(18, 6) := p_cleaning_fee;
  v_clean_ccy char(3) := p_cleaning_currency;
begin
  perform 1 from catalog.accommodation_units where id = p_unit_id for update;

  if (v_clean_fee is null) <> (v_clean_ccy is null) then
    raise exception 'cleaning fee and currency must both be null or both set'
      using errcode = 'check_violation';
  end if;

  select
    min(o.amount),
    avg(o.amount)::numeric(18, 6),
    max(o.amount),
    count(*)::integer,
    md5(
      coalesce(string_agg(o.amount::text, ',' order by o.observed_on, o.id), '')
      || '|clean:' || coalesce(v_clean_fee::text, '')
      || ':' || coalesce(v_clean_ccy, '')
    )
  into v_min, v_mean, v_max, v_count, v_fingerprint
  from pricing.rate_observations o
  where o.accommodation_unit_id = p_unit_id
    and o.year_month = v_month
    and o.occupancy_code = p_occupancy_code
    and o.currency = p_currency
    and o.price_unit = p_price_unit
    and o.is_comparable = true;

  if v_count is null or v_count = 0 then
    raise exception 'no comparable observations for unit % month %', p_unit_id, v_month
      using errcode = 'no_data_found';
  end if;

  select p.* into v_current
  from pricing.monthly_accommodation_profiles p
  where p.accommodation_unit_id = p_unit_id
    and p.year_month = v_month
    and p.occupancy_code = p_occupancy_code
    and p.price_unit = p_price_unit
    and p.currency = p_currency
    and p.profile_kind = 'sampled_estimate'
    and p.effective_until is null
  order by p.version_no desc
  limit 1
  for update;

  if found and v_current.observation_fingerprint = v_fingerprint
     and v_current.amount_min is not distinct from v_min
     and v_current.amount_mean is not distinct from v_mean
     and v_current.amount_max is not distinct from v_max
     and v_current.sample_count = v_count
     and v_current.mandatory_cleaning_fee is not distinct from v_clean_fee
     and v_current.cleaning_fee_currency is not distinct from v_clean_ccy
  then
    return v_current;
  end if;

  select coalesce(max(version_no), 0) + 1 into v_next_version
  from pricing.monthly_accommodation_profiles
  where accommodation_unit_id = p_unit_id
    and year_month = v_month
    and occupancy_code = p_occupancy_code
    and price_unit = p_price_unit
    and currency = p_currency
    and profile_kind = 'sampled_estimate';

  -- Close open prior: empty the range when from >= today (same-day), else until = today.
  update pricing.monthly_accommodation_profiles
    set effective_until = case
      when effective_from >= current_date then effective_from
      else current_date
    end
  where accommodation_unit_id = p_unit_id
    and year_month = v_month
    and occupancy_code = p_occupancy_code
    and price_unit = p_price_unit
    and currency = p_currency
    and profile_kind = 'sampled_estimate'
    and effective_until is null;

  v_new_from := case when v_next_version = 1 then date '2000-01-01' else current_date end;

  insert into pricing.monthly_accommodation_profiles (
    accommodation_unit_id, year_month, occupancy_code, price_unit, currency,
    profile_kind, version_no, amount_min, amount_mean, amount_max, sample_count,
    observation_fingerprint, tax_inclusion, mandatory_cleaning_fee, cleaning_fee_currency,
    effective_from, methodology, verification_status, created_by
  ) values (
    p_unit_id, v_month, p_occupancy_code, p_price_unit, p_currency,
    'sampled_estimate', v_next_version, v_min, v_mean, v_max, v_count,
    v_fingerprint, 'unknown', v_clean_fee, v_clean_ccy,
    v_new_from,
    'Backend min/mean/max over comparable rate_observations for the month',
    'unverified', p_created_by
  )
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function pricing.select_monthly_profile(
  p_unit_id uuid,
  p_year_month date,
  p_occupancy_code text,
  p_currency char(3),
  p_on_date date default current_date,
  p_price_unit pricing.price_unit default 'per_night',
  p_prefer_kind pricing.rate_amount_kind default null
)
returns pricing.monthly_accommodation_profiles
language sql
stable
set search_path = pricing, pg_temp
as $$
  select p.*
  from pricing.monthly_accommodation_profiles p
  where p.accommodation_unit_id = p_unit_id
    and p.year_month = date_trunc('month', p_year_month)::date
    and p.occupancy_code = p_occupancy_code
    and p.currency = p_currency
    and p.price_unit = p_price_unit
    and p.effective_from <= p_on_date
    and (p.effective_until is null or p.effective_until > p_on_date)
    and p.verification_status is distinct from 'rejected'
    and (p_prefer_kind is null or p.profile_kind = p_prefer_kind)
  order by
    case p.profile_kind
      when 'supplier_provided' then 1
      when 'sampled_estimate' then 2
      when 'modelled_estimate' then 3
      else 9
    end,
    p.version_no desc,
    p.created_at desc
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Approved FX references
-- ---------------------------------------------------------------------------
create table if not exists pricing.fx_references (
  id uuid primary key default gen_random_uuid(),
  base_currency char(3) not null references pricing.currencies(code),
  quote_currency char(3) not null references pricing.currencies(code),
  rate numeric(18, 8) not null check (rate > 0),
  effective_on date not null,
  source text not null,
  approved_at timestamptz not null default now(),
  approved_by uuid null,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  constraint fx_references_pair_distinct check (base_currency <> quote_currency),
  constraint fx_references_unique_day unique (base_currency, quote_currency, effective_on, source)
);

create index if not exists idx_fx_references_lookup
  on pricing.fx_references (base_currency, quote_currency, effective_on desc)
  where is_active;

-- ---------------------------------------------------------------------------
-- Commercial settings (versioned; unsigned margin stays inactive for traveler totals)
-- ---------------------------------------------------------------------------
create table if not exists pricing.commercial_settings (
  id uuid primary key default gen_random_uuid(),
  version_no integer not null unique check (version_no >= 1),
  market_code text not null default 'EG_OUTBOUND',
  display_currency char(3) not null references pricing.currencies(code),
  gross_margin_rate numeric(8, 6) not null default 0.20
    check (gross_margin_rate >= 0 and gross_margin_rate < 1),
  margin_signed_off boolean not null default false,
  apply_margin boolean not null default false,
  tax_rate numeric(8, 6) not null default 0 check (tax_rate >= 0 and tax_rate < 1),
  tax_signed_off boolean not null default false,
  apply_tax boolean not null default false,
  rounding_mode pricing.rounding_mode not null default 'half_up',
  rounding_minor_units smallint not null default 0 check (rounding_minor_units >= 0 and rounding_minor_units <= 4),
  calculation_version text not null,
  effective_from timestamptz not null default now(),
  effective_until timestamptz null,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid null,
  constraint commercial_settings_window_valid
    check (effective_until is null or effective_until > effective_from),
  constraint commercial_settings_margin_gate check (
    apply_margin = false or margin_signed_off = true
  ),
  constraint commercial_settings_tax_gate check (
    apply_tax = false or tax_signed_off = true
  )
);

create index if not exists idx_commercial_settings_active
  on pricing.commercial_settings (effective_from desc);

insert into pricing.commercial_settings (
  version_no, market_code, display_currency, gross_margin_rate,
  margin_signed_off, apply_margin, tax_rate, tax_signed_off, apply_tax,
  rounding_mode, rounding_minor_units, calculation_version, effective_from, notes
)
select
  1, 'EG_OUTBOUND', 'EGP', 0.20,
  false, false, 0, false, false,
  'half_up', 0, 'estimate-calc-v1', timestamptz '2000-01-01 00:00:00+00',
  'Prompt 2 default: proposed 20% margin present but unsigned/inactive until finance sign-off'
where not exists (select 1 from pricing.commercial_settings where version_no = 1);

-- ---------------------------------------------------------------------------
-- Immutable estimate snapshots
-- ---------------------------------------------------------------------------
create table if not exists pricing.estimate_snapshots (
  id uuid primary key default gen_random_uuid(),
  calculation_version text not null,
  commercial_settings_id uuid not null references pricing.commercial_settings(id) on delete restrict,
  fx_reference_id uuid null references pricing.fx_references(id) on delete restrict,
  display_currency char(3) not null references pricing.currencies(code),
  normalized_inputs jsonb not null,
  selected_inventory jsonb not null,
  rate_versions jsonb not null,
  line_items jsonb not null,
  totals jsonb not null,
  completeness jsonb not null,
  -- Separate from price evidence / completeness
  availability jsonb not null default '{}'::jsonb,
  quote_expires_at timestamptz null,
  is_complete boolean not null,
  hard_budget_eligible boolean not null,
  created_at timestamptz not null default now(),
  created_by uuid null,
  constraint estimate_snapshots_inputs_object check (jsonb_typeof(normalized_inputs) = 'object'),
  constraint estimate_snapshots_inventory_object check (jsonb_typeof(selected_inventory) = 'object'),
  constraint estimate_snapshots_rates_object check (jsonb_typeof(rate_versions) = 'object'),
  constraint estimate_snapshots_lines_array check (jsonb_typeof(line_items) = 'array'),
  constraint estimate_snapshots_totals_object check (jsonb_typeof(totals) = 'object'),
  constraint estimate_snapshots_completeness_object check (jsonb_typeof(completeness) = 'object'),
  constraint estimate_snapshots_budget_gate check (
    hard_budget_eligible = false or is_complete = true
  )
);

create index if not exists idx_estimate_snapshots_created
  on pricing.estimate_snapshots (created_at desc);

-- Immutability: no UPDATE/DELETE for non-superuser paths; trigger blocks mutations.
create or replace function pricing.forbid_estimate_snapshot_mutation()
returns trigger
language plpgsql
set search_path = pricing, pg_temp
as $$
begin
  raise exception 'estimate_snapshots are immutable'
    using errcode = 'read_only_sql_transaction';
end;
$$;

drop trigger if exists estimate_snapshots_immutable on pricing.estimate_snapshots;
create trigger estimate_snapshots_immutable
  before update or delete on pricing.estimate_snapshots
  for each row execute function pricing.forbid_estimate_snapshot_mutation();

-- ---------------------------------------------------------------------------
-- Occupancy validation helper
-- ---------------------------------------------------------------------------
create or replace function pricing.validate_unit_occupancy(
  p_unit_id uuid,
  p_adults integer,
  p_children integer default 0
)
returns boolean
language plpgsql
stable
set search_path = pricing, catalog, pg_temp
as $$
declare
  u catalog.accommodation_units%rowtype;
begin
  select * into u from catalog.accommodation_units where id = p_unit_id;
  if not found then
    raise exception 'accommodation unit not found' using errcode = 'foreign_key_violation';
  end if;
  if p_adults < 1 then
    raise exception 'adults must be >= 1' using errcode = 'check_violation';
  end if;
  if p_children < 0 then
    raise exception 'children must be >= 0' using errcode = 'check_violation';
  end if;
  if p_adults > u.max_adults then
    raise exception 'adults exceed unit max_adults' using errcode = 'check_violation';
  end if;
  if p_children > u.max_children then
    raise exception 'children exceed unit max_children' using errcode = 'check_violation';
  end if;
  if (p_adults + p_children) > u.max_occupancy then
    raise exception 'party exceeds unit max_occupancy' using errcode = 'check_violation';
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ownership validators (offer→experience, unit→place)
-- ---------------------------------------------------------------------------
create or replace function pricing.assert_offer_belongs_to_experience(
  p_offer_id uuid,
  p_experience_id uuid
)
returns void
language plpgsql
stable
set search_path = pricing, pg_temp
as $$
begin
  if not exists (
    select 1 from pricing.offers
    where id = p_offer_id
      and subject_kind = 'experience'
      and experience_id = p_experience_id
  ) then
    raise exception 'offer does not belong to experience'
      using errcode = 'check_violation';
  end if;
end;
$$;

create or replace function pricing.assert_unit_belongs_to_place(
  p_unit_id uuid,
  p_place_id uuid
)
returns void
language plpgsql
stable
set search_path = catalog, pg_temp
as $$
begin
  if not exists (
    select 1 from catalog.accommodation_units
    where id = p_unit_id and place_id = p_place_id
  ) then
    raise exception 'room/unit does not belong to property'
      using errcode = 'check_violation';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table catalog.accommodation_units enable row level security;
alter table catalog.accommodation_units force row level security;
alter table pricing.suppliers enable row level security;
alter table pricing.suppliers force row level security;
alter table pricing.offers enable row level security;
alter table pricing.offers force row level security;
alter table pricing.offer_rate_versions enable row level security;
alter table pricing.offer_rate_versions force row level security;
alter table pricing.rate_observations enable row level security;
alter table pricing.rate_observations force row level security;
alter table pricing.monthly_accommodation_profiles enable row level security;
alter table pricing.monthly_accommodation_profiles force row level security;
alter table pricing.fx_references enable row level security;
alter table pricing.fx_references force row level security;
alter table pricing.commercial_settings enable row level security;
alter table pricing.commercial_settings force row level security;
alter table pricing.estimate_snapshots enable row level security;
alter table pricing.estimate_snapshots force row level security;

-- Units: public read when parent place published + ancestry public
drop policy if exists accommodation_units_read on catalog.accommodation_units;
create policy accommodation_units_read on catalog.accommodation_units
  for select
  using (
    (
      is_active = true
      and exists (
        select 1 from catalog.places p
        where p.id = place_id
          and p.lifecycle_status = 'published'
          and catalog.destination_ancestry_is_public(p.destination_id)
      )
    )
    or identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[])
  );

drop policy if exists suppliers_staff_read on pricing.suppliers;
create policy suppliers_staff_read on pricing.suppliers
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists offers_read on pricing.offers;
create policy offers_read on pricing.offers
  for select
  using (
    identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[])
    or (
      is_active = true
      and availability_status is distinct from 'unavailable'
      and (
        (
          subject_kind = 'experience'
          and exists (
            select 1 from catalog.experiences e
            join catalog.places v on v.id = e.venue_place_id
            where e.id = experience_id
              and e.lifecycle_status = 'published'
              and v.lifecycle_status = 'published'
              and catalog.destination_ancestry_is_public(v.destination_id)
          )
        )
        or (
          subject_kind = 'accommodation_unit'
          and exists (
            select 1 from catalog.accommodation_units u
            join catalog.places p on p.id = u.place_id
            where u.id = accommodation_unit_id
              and u.is_active = true
              and p.lifecycle_status = 'published'
              and catalog.destination_ancestry_is_public(p.destination_id)
          )
        )
      )
    )
  );

-- Rate versions: travelers may read amounts for published offers, but never
-- supplier_cost_* or source_evidence (column privileges below).
drop policy if exists offer_rate_versions_read on pricing.offer_rate_versions;
create policy offer_rate_versions_read on pricing.offer_rate_versions
  for select
  using (
    identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[])
    or exists (
      select 1 from pricing.offers o
      where o.id = offer_id
        and o.is_active = true
        and o.availability_status is distinct from 'unavailable'
    )
  );

drop policy if exists rate_observations_staff on pricing.rate_observations;
create policy rate_observations_staff on pricing.rate_observations
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists monthly_profiles_read on pricing.monthly_accommodation_profiles;
create policy monthly_profiles_read on pricing.monthly_accommodation_profiles
  for select
  using (
    identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[])
    or (
      verification_status in ('unverified', 'manual_verified', 'stale')
      and exists (
        select 1 from catalog.accommodation_units u
        join catalog.places p on p.id = u.place_id
        where u.id = accommodation_unit_id
          and p.lifecycle_status = 'published'
          and catalog.destination_ancestry_is_public(p.destination_id)
      )
    )
  );

drop policy if exists fx_references_staff on pricing.fx_references;
create policy fx_references_staff on pricing.fx_references
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists commercial_settings_staff on pricing.commercial_settings;
create policy commercial_settings_staff on pricing.commercial_settings
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

-- Estimate snapshots: owner path is Nest-elevated only (no JWT select). Staff can read.
drop policy if exists estimate_snapshots_staff on pricing.estimate_snapshots;
create policy estimate_snapshots_staff on pricing.estimate_snapshots
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

-- Column-level protection for supplier costs / source evidence
revoke select on pricing.offer_rate_versions from helm_authenticated, helm_anon;
grant select (
  id, offer_id, version_no, price_component, party_basis, occupancy_code,
  price_unit, amount_kind, amount, currency, tax_inclusion,
  effective_from, effective_until, source_ref, methodology, verified_at,
  verification_status, price_record_id, created_at
) on pricing.offer_rate_versions to helm_authenticated;

-- Staff JWT still cannot SELECT supplier_cost / source_evidence via column grants;
-- Nest elevated role (table owner / bypass) retains full access.

revoke insert, update, delete on
  catalog.accommodation_units,
  pricing.suppliers,
  pricing.offers,
  pricing.offer_rate_versions,
  pricing.rate_observations,
  pricing.monthly_accommodation_profiles,
  pricing.fx_references,
  pricing.commercial_settings,
  pricing.estimate_snapshots
from helm_authenticated, helm_anon;

grant select on
  catalog.accommodation_units,
  pricing.offers,
  pricing.monthly_accommodation_profiles
to helm_authenticated;

grant select on catalog.accommodation_units to helm_anon;
grant select on pricing.offers to helm_anon;
grant select on pricing.monthly_accommodation_profiles to helm_anon;

-- Keep observations, FX, commercial settings, snapshots, suppliers staff-select via RLS only
grant select on
  pricing.suppliers,
  pricing.rate_observations,
  pricing.fx_references,
  pricing.commercial_settings,
  pricing.estimate_snapshots
to helm_authenticated;

grant execute on function pricing.select_offer_rate(uuid, date, text, pricing.party_basis, text) to helm_authenticated;
grant execute on function pricing.select_monthly_profile(uuid, date, text, char, date, pricing.price_unit, pricing.rate_amount_kind) to helm_authenticated;
grant execute on function pricing.validate_unit_occupancy(uuid, integer, integer) to helm_authenticated;
grant execute on function pricing.assert_offer_belongs_to_experience(uuid, uuid) to helm_authenticated;
grant execute on function pricing.assert_unit_belongs_to_place(uuid, uuid) to helm_authenticated;
-- derive_sampled_monthly_profile stays elevated (writes profiles)
