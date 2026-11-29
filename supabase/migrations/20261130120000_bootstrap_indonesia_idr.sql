-- Bali / Indonesia catalog imports require country ID and currency IDR.
-- Staging already has these rows; this migration makes seedless local/CI DBs match.
-- Preserve existing rows. Do not seed destinations or places.
insert into pricing.currencies (code, name_en, name_ar, minor_units)
values ('IDR', 'Indonesian Rupiah', 'روبية إندونيسية', 2)
on conflict (code) do nothing;

insert into geo.countries (code, name_en, name_ar, default_currency)
values ('ID', 'Indonesia', 'إندونيسيا', 'IDR')
on conflict (code) do nothing;
