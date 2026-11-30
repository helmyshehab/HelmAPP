-- Thailand catalog imports require country TH and currency THB.
-- Staging may already have these rows; this migration makes seedless local/CI DBs match.
-- Preserve existing rows. Do not seed destinations or places.
insert into pricing.currencies (code, name_en, name_ar, minor_units)
values ('THB', 'Thai Baht', 'بات تايلاندي', 2)
on conflict (code) do nothing;

insert into geo.countries (code, name_en, name_ar, default_currency)
values ('TH', 'Thailand', 'تايلاند', 'THB')
on conflict (code) do nothing;
