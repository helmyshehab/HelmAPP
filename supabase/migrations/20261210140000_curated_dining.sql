-- Curated dining extends catalog.places. One venue, many curation categories.
-- Traveler status stays catalog.lifecycle_status. Dining "pending_review" is pending_verification.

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

alter table catalog.place_dining_details
  alter column opening_hours drop not null,
  alter column opening_hours drop default;

alter table catalog.place_dining_details
  add column if not exists venue_kind text,
  add column if not exists google_place_id text,
  add column if not exists instagram_url text,
  add column if not exists google_maps_url text,
  add column if not exists recommended_visit_windows jsonb,
  add column if not exists normalized_name text,
  add column if not exists price_min_minor integer,
  add column if not exists price_max_minor integer,
  add column if not exists price_currency char(3);

alter table catalog.place_dining_details
  drop constraint if exists place_dining_venue_kind_check;
alter table catalog.place_dining_details
  add constraint place_dining_venue_kind_check
  check (venue_kind is null or venue_kind in ('restaurant', 'cafe', 'hybrid'));

alter table catalog.place_dining_details
  drop constraint if exists place_dining_price_pair;
alter table catalog.place_dining_details
  add constraint place_dining_price_pair check (
    (price_min_minor is null and price_max_minor is null and price_currency is null)
    or (
      price_min_minor is not null
      and price_max_minor is not null
      and price_currency is not null
      and price_min_minor >= 0
      and price_max_minor >= price_min_minor
    )
  );

create unique index if not exists uq_place_dining_google_place
  on catalog.place_dining_details (google_place_id)
  where google_place_id is not null;

create unique index if not exists uq_dining_normalized_name_city
  on catalog.places (destination_id, city_id, catalog.normalize_venue_name(name_en))
  where category in ('restaurant', 'cafe')
    and city_id is not null
    and catalog.normalize_venue_name(name_en) is not null;

create table if not exists catalog.place_dining_categories (
  place_id uuid not null references catalog.places(id) on delete cascade,
  category text not null,
  created_at timestamptz not null default now(),
  primary key (place_id, category),
  constraint place_dining_categories_known check (
    category in ('must_visit', 'instagrammable_best_views')
  )
);

alter table catalog.place_dining_categories enable row level security;
alter table catalog.place_dining_categories force row level security;

drop policy if exists place_dining_categories_read on catalog.place_dining_categories;
create policy place_dining_categories_read on catalog.place_dining_categories
  for select using (catalog.place_is_readable(place_id));

drop policy if exists place_dining_categories_admin on catalog.place_dining_categories;
create policy place_dining_categories_admin on catalog.place_dining_categories
  for all
  using (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]))
  with check (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]));

create or replace function catalog.enforce_dining_category_write()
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

drop trigger if exists place_dining_categories_write_gate on catalog.place_dining_categories;
create trigger place_dining_categories_write_gate
  before insert or update or delete on catalog.place_dining_categories
  for each row execute function catalog.enforce_dining_category_write();

grant select on catalog.place_dining_categories to helm_authenticated, helm_anon;

insert into catalog.tags (slug, name_en, name_ar, is_active)
values
  ('ocean_view', 'Ocean view', 'منظر على البحر', true),
  ('sunset', 'Sunset', 'غروب', true),
  ('beachfront', 'Beachfront', 'على الشاطئ', true),
  ('jungle', 'Jungle', 'غابة', true),
  ('romantic', 'Romantic', 'رومانسي', true),
  ('fine_dining', 'Fine dining', 'طعام فاخر', true),
  ('breakfast', 'Breakfast', 'إفطار', true),
  ('brunch', 'Brunch', 'برانش', true),
  ('local_food', 'Local food', 'طعام محلي', true)
on conflict (slug) do nothing;
