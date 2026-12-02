-- HELM Prompt 1 — Catalog integrity and field provenance (revision B)
-- Additive only. Nest ContentWriteHelper is the sole owner of content_revision bumps
-- and stale-proposal invalidation. Triggers enforce protection + helper gate + ancestry helpers.

-- ---------------------------------------------------------------------------
-- content_revision on existing parents
-- ---------------------------------------------------------------------------
alter table catalog.destinations
  add column if not exists content_revision integer not null default 1
    constraint destinations_content_revision_positive check (content_revision >= 1);

alter table catalog.places
  add column if not exists content_revision integer not null default 1
    constraint places_content_revision_positive check (content_revision >= 1);

-- ---------------------------------------------------------------------------
-- experiences
-- ---------------------------------------------------------------------------
create table if not exists catalog.experiences (
  id uuid primary key default gen_random_uuid(),
  venue_place_id uuid not null references catalog.places(id) on delete restrict,
  offering_place_id uuid null references catalog.places(id) on delete restrict,
  slug text not null,
  name_en text not null,
  name_ar text not null,
  lifecycle_status catalog.lifecycle_status not null default 'draft',
  content_revision integer not null default 1
    constraint experiences_content_revision_positive check (content_revision >= 1),
  verified_by uuid,
  verified_at timestamptz,
  approved_by uuid,
  approved_at timestamptz,
  rejected_by uuid,
  rejected_at timestamptz,
  rejection_reason text,
  archived_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint experiences_venue_slug_unique unique (venue_place_id, slug),
  constraint experiences_offering_place_unique unique (offering_place_id)
);

create index if not exists idx_experiences_venue_lifecycle
  on catalog.experiences (venue_place_id, lifecycle_status);

drop trigger if exists experiences_set_updated_at on catalog.experiences;
create trigger experiences_set_updated_at
  before update on catalog.experiences
  for each row execute function ops.set_updated_at();

drop trigger if exists experiences_enforce_lifecycle on catalog.experiences;
create trigger experiences_enforce_lifecycle
  before update of lifecycle_status on catalog.experiences
  for each row execute function catalog.enforce_lifecycle_transition();

drop trigger if exists experiences_enforce_create_lifecycle on catalog.experiences;
create trigger experiences_enforce_create_lifecycle
  before insert on catalog.experiences
  for each row execute function catalog.enforce_create_lifecycle();

-- Venue and offering must share destination_id (including when offering = venue).
-- Eager BEFORE check for fast-fail; deferred CONSTRAINT TRIGGER below is the
-- commit-time authority under concurrent place moves.
create or replace function catalog.enforce_experience_same_destination()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
declare
  venue_dest uuid;
  offering_dest uuid;
begin
  select destination_id into venue_dest from catalog.places where id = new.venue_place_id;
  if venue_dest is null then
    raise exception 'experience venue_place_id not found' using errcode = 'foreign_key_violation';
  end if;
  if new.offering_place_id is not null then
    select destination_id into offering_dest from catalog.places where id = new.offering_place_id;
    if offering_dest is null then
      raise exception 'experience offering_place_id not found' using errcode = 'foreign_key_violation';
    end if;
    if offering_dest is distinct from venue_dest then
      raise exception 'experience venue and offering must share destination_id'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists experiences_enforce_same_destination on catalog.experiences;
create trigger experiences_enforce_same_destination
  before insert or update of venue_place_id, offering_place_id on catalog.experiences
  for each row execute function catalog.enforce_experience_same_destination();

-- Commit-time re-check: concurrent experience INSERT + place destination UPDATE can both
-- pass the BEFORE triggers (each reading a snapshot without the other's write).
create or replace function catalog.check_experience_same_destination_at_commit()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
declare
  venue_dest uuid;
  offering_dest uuid;
begin
  if new.offering_place_id is null then
    return null;
  end if;
  select destination_id into venue_dest from catalog.places where id = new.venue_place_id;
  select destination_id into offering_dest from catalog.places where id = new.offering_place_id;
  if venue_dest is null or offering_dest is null then
    raise exception 'experience venue/offering place missing at commit'
      using errcode = 'foreign_key_violation';
  end if;
  if venue_dest is distinct from offering_dest then
    raise exception 'experience venue and offering must share destination_id'
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

drop trigger if exists experiences_same_destination_at_commit on catalog.experiences;
create constraint trigger experiences_same_destination_at_commit
  after insert or update of venue_place_id, offering_place_id on catalog.experiences
  deferrable initially deferred
  for each row
  when (new.offering_place_id is not null)
  execute function catalog.check_experience_same_destination_at_commit();

-- When a place moves destinations, linked experience venue/offering pairs must stay aligned.
create or replace function catalog.enforce_place_move_keeps_experience_destination()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.destination_id is distinct from old.destination_id then
    if exists (
      select 1
      from catalog.experiences e
      join catalog.places other on (
        (e.venue_place_id = new.id and e.offering_place_id = other.id)
        or (e.offering_place_id = new.id and e.venue_place_id = other.id)
      )
      where e.offering_place_id is not null
        and e.venue_place_id is distinct from e.offering_place_id
        and other.destination_id is distinct from new.destination_id
    ) then
      raise exception 'cannot move place: linked experience venue/offering would span destinations'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists places_enforce_experience_destination on catalog.places;
create trigger places_enforce_experience_destination
  before update of destination_id on catalog.places
  for each row execute function catalog.enforce_place_move_keeps_experience_destination();

-- Commit-time peer check for place moves overlapping in-flight experience creates.
create or replace function catalog.check_place_experience_destination_at_commit()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
begin
  if new.destination_id is not distinct from old.destination_id then
    return null;
  end if;
  if exists (
    select 1
    from catalog.experiences e
    join catalog.places other on (
      (e.venue_place_id = new.id and e.offering_place_id = other.id)
      or (e.offering_place_id = new.id and e.venue_place_id = other.id)
    )
    where e.offering_place_id is not null
      and e.venue_place_id is distinct from e.offering_place_id
      and other.destination_id is distinct from new.destination_id
  ) then
    raise exception 'cannot move place: linked experience venue/offering would span destinations'
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

drop trigger if exists places_experience_destination_at_commit on catalog.places;
create constraint trigger places_experience_destination_at_commit
  after update of destination_id on catalog.places
  deferrable initially deferred
  for each row
  when (old.destination_id is distinct from new.destination_id)
  execute function catalog.check_place_experience_destination_at_commit();

-- ---------------------------------------------------------------------------
-- revision status enum
-- ---------------------------------------------------------------------------
do $$ begin
  create type catalog.entity_revision_status as enum (
    'draft',
    'pending_review',
    'approved',
    'rejected',
    'superseded',
    'stale'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type catalog.field_evidence_classification as enum (
    'reported_fact',
    'verified_fact',
    'administrator_value',
    'ai_editorial',
    'modelled_estimate'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type catalog.field_evidence_conflict_state as enum (
    'none',
    'conflict',
    'stale'
  );
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- entity_revisions
-- ---------------------------------------------------------------------------
create table if not exists catalog.entity_revisions (
  id uuid primary key default gen_random_uuid(),
  place_id uuid null references catalog.places(id) on delete cascade,
  destination_id uuid null references catalog.destinations(id) on delete cascade,
  experience_id uuid null references catalog.experiences(id) on delete cascade,
  revision_no integer not null check (revision_no >= 1),
  base_content_revision integer not null check (base_content_revision >= 1),
  status catalog.entity_revision_status not null default 'draft',
  proposed_fields jsonb not null default '{}'::jsonb
    constraint entity_revisions_proposed_fields_object check (jsonb_typeof(proposed_fields) = 'object'),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  reviewed_by uuid null,
  reviewed_at timestamptz null,
  rejection_reason text null,
  applied_content_revision integer null,
  applied_result jsonb null,
  constraint entity_revisions_one_parent check (
    (place_id is not null)::int
      + (destination_id is not null)::int
      + (experience_id is not null)::int = 1
  )
);

create unique index if not exists uq_entity_revisions_place_no
  on catalog.entity_revisions (place_id, revision_no) where place_id is not null;
create unique index if not exists uq_entity_revisions_destination_no
  on catalog.entity_revisions (destination_id, revision_no) where destination_id is not null;
create unique index if not exists uq_entity_revisions_experience_no
  on catalog.entity_revisions (experience_id, revision_no) where experience_id is not null;

create unique index if not exists uq_entity_revisions_place_pending
  on catalog.entity_revisions (place_id) where place_id is not null and status = 'pending_review';
create unique index if not exists uq_entity_revisions_destination_pending
  on catalog.entity_revisions (destination_id)
  where destination_id is not null and status = 'pending_review';
create unique index if not exists uq_entity_revisions_experience_pending
  on catalog.entity_revisions (experience_id)
  where experience_id is not null and status = 'pending_review';

-- ---------------------------------------------------------------------------
-- field_evidence
-- ---------------------------------------------------------------------------
create table if not exists catalog.field_evidence (
  id uuid primary key default gen_random_uuid(),
  place_id uuid null references catalog.places(id) on delete cascade,
  destination_id uuid null references catalog.destinations(id) on delete cascade,
  experience_id uuid null references catalog.experiences(id) on delete cascade,
  revision_id uuid not null references catalog.entity_revisions(id) on delete cascade,
  field_key text not null,
  source_id uuid null references catalog.sources(id) on delete restrict,
  approved_reference text null,
  classification catalog.field_evidence_classification not null,
  extraction_method text not null,
  observed_at timestamptz null,
  verified_at timestamptz null,
  verified_by uuid null,
  conflict_state catalog.field_evidence_conflict_state not null default 'none',
  created_at timestamptz not null default now(),
  constraint field_evidence_one_parent check (
    (place_id is not null)::int
      + (destination_id is not null)::int
      + (experience_id is not null)::int = 1
  ),
  constraint field_evidence_source_or_ref check (
    source_id is not null or (approved_reference is not null and length(trim(approved_reference)) > 0)
  )
);

create index if not exists idx_field_evidence_revision_field
  on catalog.field_evidence (revision_id, field_key);
create index if not exists idx_field_evidence_place_field
  on catalog.field_evidence (place_id, field_key) where place_id is not null;
create index if not exists idx_field_evidence_destination_field
  on catalog.field_evidence (destination_id, field_key) where destination_id is not null;
create index if not exists idx_field_evidence_experience_field
  on catalog.field_evidence (experience_id, field_key) where experience_id is not null;

create or replace function catalog.enforce_field_evidence_matches_revision()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
declare
  rev record;
begin
  select place_id, destination_id, experience_id into rev
  from catalog.entity_revisions where id = new.revision_id;
  if not found then
    raise exception 'field_evidence revision_id not found' using errcode = 'foreign_key_violation';
  end if;
  if rev.place_id is distinct from new.place_id
     or rev.destination_id is distinct from new.destination_id
     or rev.experience_id is distinct from new.experience_id then
    raise exception 'field_evidence entity must match revision entity'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists field_evidence_matches_revision on catalog.field_evidence;
create trigger field_evidence_matches_revision
  before insert or update of revision_id, place_id, destination_id, experience_id
  on catalog.field_evidence
  for each row execute function catalog.enforce_field_evidence_matches_revision();

-- ---------------------------------------------------------------------------
-- protected_fields
-- ---------------------------------------------------------------------------
create table if not exists catalog.protected_fields (
  id uuid primary key default gen_random_uuid(),
  place_id uuid null references catalog.places(id) on delete cascade,
  destination_id uuid null references catalog.destinations(id) on delete cascade,
  experience_id uuid null references catalog.experiences(id) on delete cascade,
  field_key text not null,
  protected boolean not null default true,
  protected_by uuid not null,
  protected_at timestamptz not null default now(),
  release_reason text null,
  released_by uuid null,
  released_at timestamptz null,
  constraint protected_fields_one_parent check (
    (place_id is not null)::int
      + (destination_id is not null)::int
      + (experience_id is not null)::int = 1
  ),
  constraint protected_fields_release_shape check (
    (protected = true and released_at is null and released_by is null)
    or (protected = false and released_at is not null and released_by is not null
        and release_reason is not null and length(trim(release_reason)) > 0)
  )
);

create unique index if not exists uq_protected_fields_place_active
  on catalog.protected_fields (place_id, field_key)
  where place_id is not null and protected;
create unique index if not exists uq_protected_fields_destination_active
  on catalog.protected_fields (destination_id, field_key)
  where destination_id is not null and protected;
create unique index if not exists uq_protected_fields_experience_active
  on catalog.protected_fields (experience_id, field_key)
  where experience_id is not null and protected;

-- ---------------------------------------------------------------------------
-- Full destination ancestry publication helper
-- SECURITY DEFINER so destination SELECT policies can call this without
-- re-entering destinations_read_published (recursive RLS).
-- Requires every ancestor including self to be published AND the walk to
-- reach a root row (parent_id is null).
-- ---------------------------------------------------------------------------
create or replace function catalog.destination_ancestry_is_public(p_destination_id uuid)
returns boolean
language sql
stable
security definer
set search_path = catalog, pg_temp
as $$
  with recursive chain as (
    select d.id, d.parent_id, d.lifecycle_status, 1 as depth
    from catalog.destinations d
    where d.id = p_destination_id
    union all
    select p.id, p.parent_id, p.lifecycle_status, c.depth + 1
    from catalog.destinations p
    join chain c on p.id = c.parent_id
    where c.depth < 32
  )
  select coalesce(
    (
      select bool_and(lifecycle_status = 'published')
             and bool_or(parent_id is null)
      from chain
    ),
    false
  );
$$;

revoke all on function catalog.destination_ancestry_is_public(uuid) from public;
grant execute on function catalog.destination_ancestry_is_public(uuid) to public;

-- ---------------------------------------------------------------------------
-- Content-write helper gate + protected-field enforcement (NOT revision owner)
-- Nest ContentWriteHelper is the sole owner of content_revision + stale marking.
-- Fail closed: absent or empty transaction setting must evaluate to false.
-- ---------------------------------------------------------------------------
create or replace function catalog.content_write_helper_active()
returns boolean
language sql
stable
as $$
  select coalesce(current_setting('catalog.content_write_helper', true), '') = '1';
$$;

-- Map column names to field_keys for places
create or replace function catalog.place_content_columns_changed(old catalog.places, new catalog.places)
returns text[]
language plpgsql
immutable
as $$
declare
  keys text[] := '{}';
begin
  if old.name_en is distinct from new.name_en then keys := array_append(keys, 'place.name_en'); end if;
  if old.name_ar is distinct from new.name_ar then keys := array_append(keys, 'place.name_ar'); end if;
  if old.subcategory is distinct from new.subcategory then keys := array_append(keys, 'place.subcategory'); end if;
  if old.short_description_en is distinct from new.short_description_en then keys := array_append(keys, 'place.short_description_en'); end if;
  if old.short_description_ar is distinct from new.short_description_ar then keys := array_append(keys, 'place.short_description_ar'); end if;
  if old.description_en is distinct from new.description_en then keys := array_append(keys, 'place.description_en'); end if;
  if old.description_ar is distinct from new.description_ar then keys := array_append(keys, 'place.description_ar'); end if;
  if old.latitude is distinct from new.latitude then keys := array_append(keys, 'place.latitude'); end if;
  if old.longitude is distinct from new.longitude then keys := array_append(keys, 'place.longitude'); end if;
  if old.address_text is distinct from new.address_text then keys := array_append(keys, 'place.address_text'); end if;
  if old.website_url is distinct from new.website_url then keys := array_append(keys, 'place.website_url'); end if;
  if old.contact_phone is distinct from new.contact_phone then keys := array_append(keys, 'place.contact_phone'); end if;
  if old.contact_email is distinct from new.contact_email then keys := array_append(keys, 'place.contact_email'); end if;
  if old.price_level is distinct from new.price_level then keys := array_append(keys, 'place.price_level'); end if;
  if old.destination_id is distinct from new.destination_id then keys := array_append(keys, 'place.destination_id'); end if;
  if old.is_featured is distinct from new.is_featured then keys := array_append(keys, 'place.is_featured'); end if;
  return keys;
end;
$$;

create or replace function catalog.enforce_place_content_write_gate()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
declare
  changed text[];
  blocked text;
begin
  if tg_op = 'INSERT' then
    if not catalog.content_write_helper_active() then
      raise exception 'catalog content writes require Nest content write helper'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  changed := catalog.place_content_columns_changed(old, new);
  -- content_revision may only be advanced by the helper (allowed when gate active)
  if old.content_revision is distinct from new.content_revision
     and not catalog.content_write_helper_active() then
    raise exception 'content_revision may only change via Nest content write helper'
      using errcode = 'check_violation';
  end if;

  if cardinality(changed) = 0 then
    return new;
  end if;

  if not catalog.content_write_helper_active() then
    raise exception 'catalog content writes require Nest content write helper'
      using errcode = 'check_violation';
  end if;

  select pf.field_key into blocked
  from catalog.protected_fields pf
  where pf.place_id = new.id and pf.protected and pf.field_key = any (changed)
  limit 1;
  if blocked is not null then
    raise exception 'protected field % cannot be changed without release', blocked
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists places_enforce_content_write_gate on catalog.places;
create trigger places_enforce_content_write_gate
  before insert or update on catalog.places
  for each row execute function catalog.enforce_place_content_write_gate();

create or replace function catalog.destination_content_columns_changed(
  old catalog.destinations, new catalog.destinations
)
returns text[]
language plpgsql
immutable
as $$
declare
  keys text[] := '{}';
begin
  if old.name_en is distinct from new.name_en then keys := array_append(keys, 'destination.name_en'); end if;
  if old.name_ar is distinct from new.name_ar then keys := array_append(keys, 'destination.name_ar'); end if;
  if old.short_description_en is distinct from new.short_description_en then keys := array_append(keys, 'destination.short_description_en'); end if;
  if old.short_description_ar is distinct from new.short_description_ar then keys := array_append(keys, 'destination.short_description_ar'); end if;
  if old.description_en is distinct from new.description_en then keys := array_append(keys, 'destination.description_en'); end if;
  if old.description_ar is distinct from new.description_ar then keys := array_append(keys, 'destination.description_ar'); end if;
  if old.parent_id is distinct from new.parent_id then keys := array_append(keys, 'destination.parent_id'); end if;
  if old.city_id is distinct from new.city_id then keys := array_append(keys, 'destination.city_id'); end if;
  if old.is_featured is distinct from new.is_featured then keys := array_append(keys, 'destination.is_featured'); end if;
  if old.timezone is distinct from new.timezone then keys := array_append(keys, 'destination.timezone'); end if;
  return keys;
end;
$$;

create or replace function catalog.enforce_destination_content_write_gate()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
declare
  changed text[];
  blocked text;
begin
  if tg_op = 'INSERT' then
    if not catalog.content_write_helper_active() then
      raise exception 'catalog content writes require Nest content write helper'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if old.content_revision is distinct from new.content_revision
     and not catalog.content_write_helper_active() then
    raise exception 'content_revision may only change via Nest content write helper'
      using errcode = 'check_violation';
  end if;

  changed := catalog.destination_content_columns_changed(old, new);
  if cardinality(changed) = 0 then
    return new;
  end if;

  if not catalog.content_write_helper_active() then
    raise exception 'catalog content writes require Nest content write helper'
      using errcode = 'check_violation';
  end if;

  select pf.field_key into blocked
  from catalog.protected_fields pf
  where pf.destination_id = new.id and pf.protected and pf.field_key = any (changed)
  limit 1;
  if blocked is not null then
    raise exception 'protected field % cannot be changed without release', blocked
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists destinations_enforce_content_write_gate on catalog.destinations;
create trigger destinations_enforce_content_write_gate
  before insert or update on catalog.destinations
  for each row execute function catalog.enforce_destination_content_write_gate();

create or replace function catalog.enforce_experience_content_write_gate()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
declare
  blocked text;
  content_changed boolean;
begin
  if tg_op = 'INSERT' then
    if not catalog.content_write_helper_active() then
      raise exception 'catalog content writes require Nest content write helper'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if old.content_revision is distinct from new.content_revision
     and not catalog.content_write_helper_active() then
    raise exception 'content_revision may only change via Nest content write helper'
      using errcode = 'check_violation';
  end if;

  content_changed :=
    old.name_en is distinct from new.name_en
    or old.name_ar is distinct from new.name_ar
    or old.slug is distinct from new.slug
    or old.venue_place_id is distinct from new.venue_place_id
    or old.offering_place_id is distinct from new.offering_place_id;

  if not content_changed then
    return new;
  end if;

  if not catalog.content_write_helper_active() then
    raise exception 'catalog content writes require Nest content write helper'
      using errcode = 'check_violation';
  end if;

  if exists (
    select 1 from catalog.protected_fields pf
    where pf.experience_id = new.id and pf.protected
      and pf.field_key in ('experience.name_en', 'experience.name_ar', 'experience.slug')
      and (
        (pf.field_key = 'experience.name_en' and old.name_en is distinct from new.name_en)
        or (pf.field_key = 'experience.name_ar' and old.name_ar is distinct from new.name_ar)
        or (pf.field_key = 'experience.slug' and old.slug is distinct from new.slug)
      )
  ) then
    select pf.field_key into blocked
    from catalog.protected_fields pf
    where pf.experience_id = new.id and pf.protected
    limit 1;
    raise exception 'protected field % cannot be changed without release', blocked
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists experiences_enforce_content_write_gate on catalog.experiences;
create trigger experiences_enforce_content_write_gate
  before insert or update on catalog.experiences
  for each row execute function catalog.enforce_experience_content_write_gate();

-- Detail tables: require helper gate on insert/update (protection checked in Nest by field_key)
create or replace function catalog.enforce_detail_content_write_gate()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
begin
  if not catalog.content_write_helper_active() then
    raise exception 'catalog content writes require Nest content write helper'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'place_accommodation_details',
    'place_dining_details',
    'place_attraction_details',
    'place_activity_details',
    'place_nightlife_details',
    'place_transport_details'
  ]
  loop
    execute format('drop trigger if exists %I_content_write_gate on catalog.%I', t, t);
    execute format(
      'create trigger %I_content_write_gate before insert or update on catalog.%I
       for each row execute function catalog.enforce_detail_content_write_gate()',
      t, t
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- RLS for new tables (staff select only; mutations via elevated Nest role)
-- ---------------------------------------------------------------------------
alter table catalog.experiences enable row level security;
alter table catalog.experiences force row level security;
alter table catalog.entity_revisions enable row level security;
alter table catalog.entity_revisions force row level security;
alter table catalog.field_evidence enable row level security;
alter table catalog.field_evidence force row level security;
alter table catalog.protected_fields enable row level security;
alter table catalog.protected_fields force row level security;

drop policy if exists experiences_read on catalog.experiences;
create policy experiences_read on catalog.experiences
  for select
  using (
    (
      lifecycle_status = 'published'
      and exists (
        select 1 from catalog.places p
        where p.id = venue_place_id
          and p.lifecycle_status = 'published'
          and catalog.destination_ancestry_is_public(p.destination_id)
      )
      and (
        offering_place_id is null
        or exists (
          select 1 from catalog.places o
          where o.id = offering_place_id and o.lifecycle_status = 'published'
        )
      )
    )
    or identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[])
  );

drop policy if exists entity_revisions_staff_select on catalog.entity_revisions;
create policy entity_revisions_staff_select on catalog.entity_revisions
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists field_evidence_staff_select on catalog.field_evidence;
create policy field_evidence_staff_select on catalog.field_evidence
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

drop policy if exists protected_fields_staff_select on catalog.protected_fields;
create policy protected_fields_staff_select on catalog.protected_fields
  for select
  using (identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[]));

-- Tighten public place/destination policies to require full ancestry
drop policy if exists destinations_read_published on catalog.destinations;
create policy destinations_read_published on catalog.destinations
  for select
  using (
    catalog.destination_ancestry_is_public(id)
    or identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[])
  );

drop policy if exists places_read_published on catalog.places;
create policy places_read_published on catalog.places
  for select
  using (
    (
      lifecycle_status = 'published'
      and catalog.destination_ancestry_is_public(destination_id)
    )
    or (publish_status = 'published' and verification_status = 'verified'
        and catalog.destination_ancestry_is_public(destination_id))
    or identity.has_any_role(array['operator','administrator','super-administrator']::identity.app_role[])
  );

-- ---------------------------------------------------------------------------
-- Revoke JWT staff DML on protectable tables (Nest elevated role retains DML)
-- ---------------------------------------------------------------------------
revoke insert, update, delete on
  catalog.places,
  catalog.destinations,
  catalog.place_accommodation_details,
  catalog.place_dining_details,
  catalog.place_attraction_details,
  catalog.place_activity_details,
  catalog.place_nightlife_details,
  catalog.place_transport_details,
  catalog.place_tags,
  catalog.destination_tags,
  catalog.place_ratings,
  catalog.experiences,
  catalog.entity_revisions,
  catalog.field_evidence,
  catalog.protected_fields
from helm_authenticated, helm_anon;

alter default privileges in schema catalog
  revoke insert, update, delete on tables from helm_authenticated, helm_anon;

grant select on
  catalog.experiences,
  catalog.entity_revisions,
  catalog.field_evidence,
  catalog.protected_fields
to helm_authenticated;

grant select on catalog.experiences to helm_anon;
