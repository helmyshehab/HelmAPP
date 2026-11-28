-- Private booking ticket/voucher objects. Signed by the backend after owner or staff checks.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'booking-documents',
  'booking-documents',
  false,
  10485760,
  array[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp'
  ]::text[]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists booking_documents_backend_only on storage.objects;
create policy booking_documents_backend_only
  on storage.objects as restrictive
  for all to anon, authenticated
  using (bucket_id <> 'booking-documents')
  with check (bucket_id <> 'booking-documents');
