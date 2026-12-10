-- Curated nightlife extends catalog.places + place_nightlife_details.
-- Seeds land as pending_verification; publish bar is enforced in Nest.

create or replace function catalog.normalize_venue_name(raw text)
returns text
language sql
immutable
as $$
  select nullif(
    trim(regexp_replace(
      translate(
        lower(coalesce(raw, '')),
        'áàâäãåéèêëíìîïóòôöõúùûüýÿñç',
        'aaaaaaeeeeiiiiooooouuuuyync'
      ),
      '[^a-z0-9]+',
      ' ',
      'g'
    )),
    ''
  );
$$;

-- Traveler areas used by Phuket nightlife venues (centroids are area locators, not venue pins).
insert into geo.areas (city_id, slug, name_en, name_ar, latitude, longitude)
select c.id, v.slug, v.name_en, v.name_ar, v.latitude, v.longitude
from geo.cities c
join (
  values
    ('patong', 'Patong', 'باتونغ', 7.899417::numeric(9, 6), 98.308718::numeric(9, 6)),
    ('kamala', 'Kamala', 'كامالا', 7.960560::numeric(9, 6), 98.283720::numeric(9, 6)),
    ('panwa', 'Cape Panwa', 'كيب بانوا', 7.806200::numeric(9, 6), 98.408100::numeric(9, 6)),
    ('choeng-thale', 'Choeng Thale', 'تشوينغ ثالي', 8.004779::numeric(9, 6), 98.297092::numeric(9, 6)),
    ('kata-noi', 'Kata Noi', 'كاتا نوي', 7.806574::numeric(9, 6), 98.296778::numeric(9, 6))
) as v(slug, name_en, name_ar, latitude, longitude) on true
where c.country_code = 'TH'
  and c.slug = 'phuket'
on conflict (city_id, slug) do update set
  name_en = excluded.name_en,
  name_ar = excluded.name_ar,
  latitude = excluded.latitude,
  longitude = excluded.longitude;

alter table catalog.place_nightlife_details
  drop constraint if exists place_nightlife_details_venue_type_check;

alter table catalog.place_nightlife_details
  add constraint place_nightlife_details_venue_type_check
  check (venue_type in (
    'nightclub',
    'techno_underground',
    'beach_club',
    'floating_beach_club',
    'sunset_lounge',
    'rooftop_bar',
    'cocktail_bar',
    'music_venue',
    'festival_venue',
    'bar_nightlife',
    'other'
  ));

alter table catalog.place_nightlife_details
  add column if not exists party_intensity smallint,
  add column if not exists price_category text,
  add column if not exists atmosphere_tags text[] not null default '{}',
  add column if not exists music_genres text[] not null default '{}',
  add column if not exists secondary_categories text[] not null default '{}',
  add column if not exists opening_hours jsonb,
  add column if not exists event_dependent_hours boolean not null default false,
  add column if not exists recommended_arrival_local text,
  add column if not exists recommended_duration_minutes integer,
  add column if not exists minimum_duration_minutes integer,
  add column if not exists maximum_duration_minutes integer,
  add column if not exists dress_code text,
  add column if not exists reservation_policy text,
  add column if not exists indoor boolean,
  add column if not exists outdoor boolean,
  add column if not exists swimming_pool boolean,
  add column if not exists sunset_view boolean,
  add column if not exists instagrammable boolean,
  add column if not exists romantic boolean,
  add column if not exists weather_dependent boolean,
  add column if not exists boat_transfer_required boolean,
  add column if not exists official_website text,
  add column if not exists google_maps_url text,
  add column if not exists instagram_url text,
  add column if not exists booking_url text,
  add column if not exists parent_place_id uuid references catalog.places(id) on delete set null,
  add column if not exists helm_priority text,
  add column if not exists is_signature_experience boolean not null default false,
  add column if not exists what_makes_it_special_en text,
  add column if not exists what_makes_it_special_ar text,
  add column if not exists entry_fee_min_minor integer,
  add column if not exists entry_fee_max_minor integer,
  add column if not exists average_spend_min_minor integer,
  add column if not exists average_spend_max_minor integer,
  add column if not exists price_currency char(3),
  add column if not exists price_is_estimated boolean not null default true,
  add column if not exists transfer_notes jsonb,
  add column if not exists normalized_name text,
  add column if not exists google_place_id text;

-- music_genres already existed; ensure not null default if older rows null (no-op if already set).
alter table catalog.place_nightlife_details
  alter column music_genres set default '{}';

alter table catalog.place_nightlife_details
  drop constraint if exists place_nightlife_party_intensity_check;
alter table catalog.place_nightlife_details
  add constraint place_nightlife_party_intensity_check
  check (party_intensity is null or (party_intensity >= 1 and party_intensity <= 5));

alter table catalog.place_nightlife_details
  drop constraint if exists place_nightlife_price_category_check;
alter table catalog.place_nightlife_details
  add constraint place_nightlife_price_category_check
  check (price_category is null or price_category in ('budget', 'moderate', 'premium', 'luxury'));

alter table catalog.place_nightlife_details
  drop constraint if exists place_nightlife_helm_priority_check;
alter table catalog.place_nightlife_details
  add constraint place_nightlife_helm_priority_check
  check (helm_priority is null or helm_priority in ('must_visit', 'highly_recommended'));

alter table catalog.place_nightlife_details
  drop constraint if exists place_nightlife_spend_pair;
alter table catalog.place_nightlife_details
  add constraint place_nightlife_spend_pair check (
    (average_spend_min_minor is null and average_spend_max_minor is null and price_currency is null)
    or (
      average_spend_min_minor is not null
      and average_spend_max_minor is not null
      and price_currency is not null
      and average_spend_min_minor >= 0
      and average_spend_max_minor >= average_spend_min_minor
    )
  );

alter table catalog.place_nightlife_details
  drop constraint if exists place_nightlife_entry_pair;
alter table catalog.place_nightlife_details
  add constraint place_nightlife_entry_pair check (
    (entry_fee_min_minor is null and entry_fee_max_minor is null)
    or (
      entry_fee_min_minor is not null
      and entry_fee_max_minor is not null
      and entry_fee_min_minor >= 0
      and entry_fee_max_minor >= entry_fee_min_minor
    )
  );

create unique index if not exists uq_place_nightlife_google_place
  on catalog.place_nightlife_details (google_place_id)
  where google_place_id is not null;

create unique index if not exists uq_nightlife_normalized_name_city
  on catalog.places (destination_id, city_id, catalog.normalize_venue_name(name_en))
  where category = 'nightlife'
    and city_id is not null
    and catalog.normalize_venue_name(name_en) is not null;

create table if not exists catalog.place_nightlife_categories (
  place_id uuid not null references catalog.places(id) on delete cascade,
  category text not null,
  created_at timestamptz not null default now(),
  primary key (place_id, category),
  constraint place_nightlife_categories_known check (
    category in (
      'nightclubs',
      'techno_underground',
      'house_electronic',
      'hip_hop_rnb',
      'beach_clubs',
      'floating_beach_clubs',
      'pool_parties',
      'sunset_lounges',
      'rooftop_bars',
      'luxury_nightlife',
      'live_music',
      'cocktail_bars',
      'must_visit',
      'signature_experience'
    )
  )
);

alter table catalog.place_nightlife_categories enable row level security;
alter table catalog.place_nightlife_categories force row level security;

drop policy if exists place_nightlife_categories_read on catalog.place_nightlife_categories;
create policy place_nightlife_categories_read on catalog.place_nightlife_categories
  for select using (catalog.place_is_readable(place_id));

drop policy if exists place_nightlife_categories_admin on catalog.place_nightlife_categories;
create policy place_nightlife_categories_admin on catalog.place_nightlife_categories
  for all
  using (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]))
  with check (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]));

create or replace function catalog.enforce_nightlife_category_write()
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

drop trigger if exists place_nightlife_categories_write_gate on catalog.place_nightlife_categories;
create trigger place_nightlife_categories_write_gate
  before insert or update or delete on catalog.place_nightlife_categories
  for each row execute function catalog.enforce_nightlife_category_write();

grant select on catalog.place_nightlife_categories to helm_authenticated, helm_anon;

insert into catalog.tags (slug, name_en, name_ar, is_active)
values
  ('nightlife', 'Nightlife', 'حياة ليلية', true),
  ('electronic_music', 'Electronic music', 'موسيقى إلكترونية', true),
  ('hip_hop', 'Hip-hop', 'هيب هوب', true),
  ('techno', 'Techno', 'تكنو', true),
  ('beach_club', 'Beach club', 'نادي شاطئي', true),
  ('rooftop', 'Rooftop', 'سطح', true),
  ('sunset', 'Sunset', 'غروب', true),
  ('luxury', 'Luxury', 'فاخر', true),
  ('pool_party', 'Pool party', 'حفلة مسبح', true),
  ('romantic', 'Romantic', 'رومانسي', true)
on conflict (slug) do nothing;
