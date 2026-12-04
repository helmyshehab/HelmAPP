-- Country media foundation constraints (plain Postgres).
-- Run after applying 20261206120000_country_media_foundation.sql.
\set ON_ERROR_STOP on

do $$
declare
  media_a uuid := gen_random_uuid();
  media_b uuid := gen_random_uuid();
begin
  -- Seed assets (countries assumed present from geo seed / prior fixtures).
  insert into catalog.media_assets (
    id, storage_bucket, storage_path, mime_type, byte_size,
    alt_text_en, is_public, is_active
  ) values
    (
      media_a, 'catalog-country-media',
      'countries/ID/cover/shared/' || media_a::text || '.jpg',
      'image/jpeg', 32, 'Indonesia cover A', true, true
    ),
    (
      media_b, 'catalog-country-media',
      'countries/ID/cover/shared/' || media_b::text || '.jpg',
      'image/jpeg', 32, 'Indonesia cover B', true, true
    );

  insert into catalog.country_media (country_code, media_id, role, platform, is_active)
  values ('ID', media_a, 'cover', 'shared', true);

  begin
    insert into catalog.country_media (country_code, media_id, role, platform, is_active)
    values ('ID', media_b, 'cover', 'shared', true);
    raise exception 'expected unique active slot violation';
  exception
    when unique_violation then
      null;
  end;

  -- Platform override may coexist with shared for the same role.
  insert into catalog.country_media (country_code, media_id, role, platform, is_active)
  values ('ID', media_b, 'cover', 'mobile', true);

  delete from catalog.country_media where media_id in (media_a, media_b);
  delete from catalog.media_assets where id in (media_a, media_b);
end $$;
