-- Required departure-city selection needs a baseline on seedless databases.
-- Use the same Cairo identity as the local seed and preserve existing rows.
insert into pricing.currencies (code, name_en, name_ar, minor_units)
values ('EGP', 'Egyptian Pound', 'جنيه مصري', 2)
on conflict (code) do nothing;

insert into geo.countries (code, name_en, name_ar, default_currency)
values ('EG', 'Egypt', 'مصر', 'EGP')
on conflict (code) do nothing;

insert into geo.cities (
  id, country_code, slug, name_en, name_ar, timezone, latitude, longitude
)
values (
  'c3333333-3333-3333-3333-333333333333',
  'EG', 'cairo', 'Cairo', 'القاهرة', 'Africa/Cairo', 30.044400, 31.235700
)
on conflict (country_code, slug) do nothing;
