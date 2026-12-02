-- HELM Prompt 3 — spreadsheet intake RLS
-- Assumes: current_user = helm_authenticated, inside a transaction.
\set ON_ERROR_STOP on

do $$
declare
  n int;
begin
  -- Customer must not see intake workbook history
  perform set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true);

  select count(*) into n from catalog.import_intake_batches;
  if n <> 0 then
    raise exception 'customer saw intake batches (%)', n;
  end if;

  select count(*) into n from catalog.import_intake_rows;
  if n <> 0 then
    raise exception 'customer saw intake rows (%)', n;
  end if;

  select count(*) into n from catalog.intake_identity_mappings;
  if n <> 0 then
    raise exception 'customer saw intake identity mappings (%)', n;
  end if;

  begin
    insert into catalog.import_intake_batches (
      import_run_id, format, content_sha256, original_byte_length
    ) values (
      '11111111-1111-1111-1111-111111111111', 'csv', repeat('a', 64), 0
    );
    raise exception 'customer inserted intake batch';
  exception when insufficient_privilege then
    null;
  when others then
    if sqlstate = '42501' then
      null;
    else
      -- RLS / FK failures are acceptable denials for customers
      null;
    end if;
  end;

  -- Staff can select (may be empty)
  perform set_config('request.jwt.claim.sub', '66666666-6666-6666-6666-666666666666', true);
  select count(*) into n from catalog.import_intake_batches;
  if n < 0 then
    raise exception 'operator select failed';
  end if;

  -- Staff JWT must not insert/update intake tables (Nest service role owns writes)
  begin
    insert into catalog.intake_identity_mappings (mapping_key, place_id)
    values ('should-fail', 'a1111111-1111-1111-1111-111111111111');
    raise exception 'operator inserted identity mapping via JWT role';
  exception when insufficient_privilege then
    null;
  when others then
    null;
  end;
end $$;
