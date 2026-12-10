-- Curated dining dishes, spending estimates, and verification fields.
-- Amounts are minor units. THB uses 2, so 400 baht is 40000.
-- A missing value stays null. Publication still uses catalog.lifecycle_status.

alter table catalog.place_dining_details
  add column if not exists light_meal_minor integer,
  add column if not exists standard_meal_minor integer,
  add column if not exists premium_meal_minor integer,
  add column if not exists meal_currency char(3),
  add column if not exists price_verification_status text,
  add column if not exists url_verification_status text,
  add column if not exists best_visit_time text,
  add column if not exists menu_url text,
  add column if not exists halal_status text,
  add column if not exists reservation_recommended boolean,
  add column if not exists service_charge_percentage numeric(5, 2),
  add column if not exists tax_percentage numeric(5, 2),
  add column if not exists minimum_spend_minor integer,
  add column if not exists recommended_order text[] not null default '{}',
  add column if not exists image_urls text[] not null default '{}',
  add column if not exists last_verified_at date;

alter table catalog.place_dining_details
  drop constraint if exists place_dining_meal_estimates_pair;

alter table catalog.place_dining_details
  add constraint place_dining_meal_estimates_pair check (
    (
      light_meal_minor is null
      and standard_meal_minor is null
      and premium_meal_minor is null
      and meal_currency is null
    )
    or (
      meal_currency is not null
      and (light_meal_minor is null or light_meal_minor >= 0)
      and (standard_meal_minor is null or standard_meal_minor >= 0)
      and (premium_meal_minor is null or premium_meal_minor >= 0)
    )
  );

alter table catalog.place_dining_details
  drop constraint if exists place_dining_estimate_status_known;

alter table catalog.place_dining_details
  add constraint place_dining_estimate_status_known check (
    price_verification_status is null
    or price_verification_status in ('editorial_estimate', 'previously_reported_unverified', 'unverified', 'verified')
  );

alter table catalog.place_dining_details
  drop constraint if exists place_dining_url_status_known;

alter table catalog.place_dining_details
  add constraint place_dining_url_status_known check (
    url_verification_status is null
    or url_verification_status in ('not_rechecked', 'unverified', 'verified')
  );

alter table catalog.place_dining_details
  drop constraint if exists place_dining_halal_status_known;

alter table catalog.place_dining_details
  add constraint place_dining_halal_status_known check (
    halal_status is null
    or halal_status in ('unverified', 'halal', 'not_halal')
  );

alter table catalog.place_dining_details
  drop constraint if exists place_dining_charge_range;

alter table catalog.place_dining_details
  add constraint place_dining_charge_range check (
    (service_charge_percentage is null or (service_charge_percentage >= 0 and service_charge_percentage <= 100))
    and (tax_percentage is null or (tax_percentage >= 0 and tax_percentage <= 100))
    and (minimum_spend_minor is null or minimum_spend_minor >= 0)
  );

create table if not exists catalog.place_dining_items (
  place_id uuid not null references catalog.places(id) on delete cascade,
  sort_order integer not null,
  kind text not null,
  name text not null,
  price_min_minor integer,
  price_max_minor integer,
  currency char(3),
  verification_status text,
  is_recommended boolean not null default false,
  primary key (place_id, sort_order),
  constraint place_dining_items_kind check (kind in ('dish', 'drink')),
  constraint place_dining_items_price check (
    (price_min_minor is null or price_min_minor >= 0)
    and (price_max_minor is null or price_max_minor >= 0)
    and (price_min_minor is null or price_max_minor is null or price_min_minor <= price_max_minor)
    and (
      (price_min_minor is null and price_max_minor is null and currency is null)
      or (currency is not null and (price_min_minor is not null or price_max_minor is not null))
    )
  ),
  constraint place_dining_items_verification check (
    verification_status is null
    or verification_status in (
      'suggested_unverified',
      'previously_reported_unverified',
      'editorial_estimate',
      'unverified',
      'verified'
    )
  )
);

alter table catalog.place_dining_items enable row level security;
alter table catalog.place_dining_items force row level security;

drop policy if exists place_dining_items_read on catalog.place_dining_items;
create policy place_dining_items_read on catalog.place_dining_items
  for select using (catalog.place_is_readable(place_id));

drop policy if exists place_dining_items_admin on catalog.place_dining_items;
create policy place_dining_items_admin on catalog.place_dining_items
  for all
  using (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]))
  with check (identity.has_any_role(array['administrator','super-administrator']::identity.app_role[]));

drop trigger if exists place_dining_items_write_gate on catalog.place_dining_items;
create trigger place_dining_items_write_gate
  before insert or update or delete on catalog.place_dining_items
  for each row execute function catalog.enforce_dining_category_write();

grant select on catalog.place_dining_items to helm_authenticated, helm_anon;

insert into catalog.tags (slug, name_en, name_ar, is_active)
values
  ('heritage', 'Heritage', 'تراث', true),
  ('street_food', 'Street food', 'طعام الشارع', true),
  ('photography', 'Photography', 'تصوير', true),
  ('seafood', 'Seafood', 'طعام بحري', true),
  ('coffee', 'Coffee', 'قهوة', true),
  ('groups', 'Groups', 'مجموعات', true),
  ('city_view', 'City view', 'إطلالة على المدينة', true)
on conflict (slug) do nothing;
