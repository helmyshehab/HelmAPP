-- Private country media bucket + Storage RLS (Supabase Storage required).
-- catalog.country_media lives in 20261206120000_country_media_foundation.sql
-- so plain-postgres CI gets the table while this file remains SUPABASE_ONLY.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'catalog-country-media',
  'catalog-country-media',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists catalog_country_media_backend_only on storage.objects;
create policy catalog_country_media_backend_only
  on storage.objects as restrictive
  for all to anon, authenticated
  using (bucket_id <> 'catalog-country-media')
  with check (bucket_id <> 'catalog-country-media');
