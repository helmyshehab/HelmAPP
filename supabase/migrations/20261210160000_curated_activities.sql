-- Curated activities extend catalog.experiences. Offers and supplier prices stay in pricing.*.
-- Estimated prices on the profile are not supplier rates. "pending_review" in a seed is pending_verification.

create table if not exists catalog.experience_profiles (
  experience_id uuid primary key references catalog.experiences(id) on delete cascade,
  activity_kind text null,
  google_place_id text null,
  official_website_url text null,
  booking_url text null,
  opening_hours jsonb null,
  duration_minutes integer null,
  season_months smallint[] null,
  weather_dependent boolean null,
  physical_intensity text null,
  min_age_years integer null,
  max_age_years integer null,
  transport_requirement text null,
  inclusions text[] null,
  exclusions text[] null,
  estimated_price_min_minor integer null,
  estimated_price_max_minor integer null,
  estimated_price_currency char(3) null,
  editorial_score numeric(5, 2) null,
  editorial_notes text null,
  is_closed boolean null,
  is_unsafe boolean null,
  suitable_parties text[] null,
  normalized_name text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint experience_profiles_kind_check check (
    activity_kind is null or activity_kind in (
      'free_attraction', 'paid_attraction', 'guided_tour', 'day_trip', 'nightlife',
      'adventure', 'beach', 'shopping', 'wellness', 'cultural', 'luxury'
    )
  ),
  constraint experience_profiles_duration_check check (
    duration_minutes is null or duration_minutes > 0
  ),
  constraint experience_profiles_intensity_check check (
    physical_intensity is null or physical_intensity in ('low', 'moderate', 'high')
  ),
  constraint experience_profiles_transport_check check (
    transport_requirement is null or transport_requirement in (
      'none', 'hotel_pickup', 'self_arranged', 'included_transfer'
    )
  ),
  constraint experience_profiles_age_check check (
    (min_age_years is null or min_age_years >= 0)
    and (max_age_years is null or max_age_years >= 0)
    and (min_age_years is null or max_age_years is null or max_age_years >= min_age_years)
  ),
  constraint experience_profiles_season_check check (
    season_months is null
    or season_months <@ array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]::smallint[]
  ),
  constraint experience_profiles_parties_check check (
    suitable_parties is null
    or suitable_parties <@ array['solo', 'couple', 'friends', 'family', 'school_group', 'luxury']::text[]
  ),
  constraint experience_profiles_estimate_pair check (
    (
      estimated_price_min_minor is null
      and estimated_price_max_minor is null
      and estimated_price_currency is null
    )
    or (
      estimated_price_min_minor is not null
      and estimated_price_max_minor is not null
      and estimated_price_currency is not null
      and estimated_price_min_minor >= 0
      and estimated_price_max_minor >= estimated_price_min_minor
    )
  ),
  constraint experience_profiles_editorial_check check (
    editorial_score is null or (editorial_score >= 0 and editorial_score <= 100)
  )
);

create unique index if not exists uq_experience_google_place
  on catalog.experience_profiles (google_place_id)
  where google_place_id is not null;

create unique index if not exists uq_activity_normalized_name_city
  on catalog.places (destination_id, city_id, catalog.normalize_venue_name(name_en))
  where category in ('activity', 'attraction', 'nightlife')
    and city_id is not null
    and catalog.normalize_venue_name(name_en) is not null;

create table if not exists catalog.experience_curation_categories (
  experience_id uuid not null references catalog.experiences(id) on delete cascade,
  category text not null,
  created_at timestamptz not null default now(),
  primary key (experience_id, category),
  constraint experience_curation_categories_known check (
    category in ('must_visit', 'must_do_experience', 'instagrammable_scenic', 'hidden_gem')
  )
);

create table if not exists catalog.editorial_score_settings (
  singleton boolean primary key default true check (singleton),
  interest_weight numeric(6, 2) not null default 30 check (interest_weight >= 0),
  budget_weight numeric(6, 2) not null default 25 check (budget_weight >= 0),
  editorial_weight numeric(6, 2) not null default 20 check (editorial_weight >= 0),
  geography_weight numeric(6, 2) not null default 15 check (geography_weight >= 0),
  season_weight numeric(6, 2) not null default 10 check (season_weight >= 0),
  updated_at timestamptz not null default now()
);

insert into catalog.editorial_score_settings (singleton)
values (true)
on conflict (singleton) do nothing;

create or replace function catalog.enforce_helper_write()
returns trigger
language plpgsql
set search_path = catalog, pg_temp
as $$
begin
  if not catalog.content_write_helper_active() then
    raise exception 'catalog content writes require Nest content write helper'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists experience_profiles_write_gate on catalog.experience_profiles;
create trigger experience_profiles_write_gate
  before insert or update or delete on catalog.experience_profiles
  for each row execute function catalog.enforce_helper_write();

drop trigger if exists experience_curation_categories_write_gate on catalog.experience_curation_categories;
create trigger experience_curation_categories_write_gate
  before insert or update or delete on catalog.experience_curation_categories
  for each row execute function catalog.enforce_helper_write();

alter table catalog.experience_profiles enable row level security;
alter table catalog.experience_profiles force row level security;
alter table catalog.experience_curation_categories enable row level security;
alter table catalog.experience_curation_categories force row level security;
alter table catalog.editorial_score_settings enable row level security;
alter table catalog.editorial_score_settings force row level security;

drop policy if exists experience_profiles_read on catalog.experience_profiles;
create policy experience_profiles_read on catalog.experience_profiles
  for select using (
    exists (
      select 1 from catalog.experiences e
      where e.id = experience_id and catalog.place_is_readable(e.venue_place_id)
    )
  );

drop policy if exists experience_profiles_admin on catalog.experience_profiles;
create policy experience_profiles_admin on catalog.experience_profiles
  for all
  using (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]))
  with check (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]));

drop policy if exists experience_curation_categories_read on catalog.experience_curation_categories;
create policy experience_curation_categories_read on catalog.experience_curation_categories
  for select using (
    exists (
      select 1 from catalog.experiences e
      where e.id = experience_id and catalog.place_is_readable(e.venue_place_id)
    )
  );

drop policy if exists experience_curation_categories_admin on catalog.experience_curation_categories;
create policy experience_curation_categories_admin on catalog.experience_curation_categories
  for all
  using (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]))
  with check (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]));

drop policy if exists editorial_score_settings_read on catalog.editorial_score_settings;
create policy editorial_score_settings_read on catalog.editorial_score_settings
  for select using (true);

drop policy if exists editorial_score_settings_admin on catalog.editorial_score_settings;
create policy editorial_score_settings_admin on catalog.editorial_score_settings
  for all
  using (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]))
  with check (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]));

grant select on catalog.editorial_score_settings to helm_authenticated, helm_anon;
grant select on catalog.experience_profiles to helm_authenticated, helm_anon;
grant select on catalog.experience_curation_categories to helm_authenticated, helm_anon;

insert into catalog.tags (slug, name_en, name_ar, is_active)
values
  ('adventure', 'Adventure', 'مغامرة', true),
  ('beach', 'Beach', 'شاطئ', true),
  ('wellness', 'Wellness', 'عافية', true),
  ('cultural', 'Cultural', 'ثقافي', true),
  ('nightlife', 'Nightlife', 'حياة ليلية', true),
  ('shopping', 'Shopping', 'تسوق', true),
  ('family', 'Family', 'عائلة', true),
  ('luxury', 'Luxury', 'فاخر', true)
on conflict (slug) do nothing;
