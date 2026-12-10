-- Wire quality_hold into catalog.assert_lifecycle_transition (enum already added).

create or replace function catalog.assert_lifecycle_transition(
  from_status catalog.lifecycle_status,
  to_status catalog.lifecycle_status
) returns boolean
language plpgsql
immutable
set search_path = catalog, pg_temp
as $$
begin
  if from_status = to_status then
    return true;
  end if;
  if from_status = 'draft' and to_status in ('pending_verification', 'quality_hold', 'archived', 'rejected') then
    return true;
  end if;
  if from_status = 'pending_verification' and to_status in ('verified', 'quality_hold', 'rejected', 'draft') then
    return true;
  end if;
  if from_status = 'quality_hold' and to_status in ('pending_verification', 'rejected', 'archived', 'draft') then
    return true;
  end if;
  if from_status = 'verified' and to_status in ('approved', 'rejected', 'pending_verification') then
    return true;
  end if;
  if from_status = 'approved' and to_status in ('published', 'rejected', 'archived') then
    return true;
  end if;
  if from_status = 'published' and to_status in ('archived') then
    return true;
  end if;
  if from_status = 'rejected' and to_status in ('draft', 'pending_verification', 'archived') then
    return true;
  end if;
  if from_status = 'archived' and to_status in ('draft') then
    return true;
  end if;
  return false;
end;
$$;

revoke all on function catalog.assert_lifecycle_transition(catalog.lifecycle_status, catalog.lifecycle_status) from public;
grant execute on function catalog.assert_lifecycle_transition(catalog.lifecycle_status, catalog.lifecycle_status) to public;
