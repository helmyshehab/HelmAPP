-- Prompt 6 hardening: one draft per preview, JWT cannot forge planner metadata.
-- Additive only. Nest elevated role retains full writes.

-- ---------------------------------------------------------------------------
-- One saved draft per preview session
-- ---------------------------------------------------------------------------
alter table trips.trip_drafts
  add column if not exists preview_session_id uuid null
    references planner.preview_sessions(id) on delete set null;

create unique index if not exists idx_trip_drafts_preview_session
  on trips.trip_drafts (preview_session_id)
  where preview_session_id is not null;

-- ---------------------------------------------------------------------------
-- Column-level grants: JWT cannot write planner metadata
-- ---------------------------------------------------------------------------
revoke insert, update on table trips.trip_drafts from helm_authenticated;

grant insert (
  id, user_id, destination_id, title, constraints_json, status,
  client_request_key, created_at, updated_at, deleted_at
) on table trips.trip_drafts to helm_authenticated;

grant update (
  destination_id, title, constraints_json, status,
  client_request_key, updated_at, deleted_at
) on table trips.trip_drafts to helm_authenticated;

grant select on table trips.trip_drafts to helm_authenticated;

-- Block JWT inserts that manufacture planner-managed drafts
create or replace function trips.trip_drafts_reject_jwt_planner_forge()
returns trigger
language plpgsql
as $$
begin
  if current_setting('role', true) = 'helm_authenticated' then
    if new.planner_source is not null
       or coalesce(new.plan_version, 1) <> 1
       or new.estimate_snapshot_id is not null
       or new.planner_versions is not null
       or new.selected_check_in is not null
       or new.selected_check_out is not null
       or new.preview_session_id is not null
    then
      raise exception 'JWT callers cannot create or set planner-managed draft metadata'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trip_drafts_reject_jwt_planner_forge_ins on trips.trip_drafts;
create trigger trip_drafts_reject_jwt_planner_forge_ins
  before insert on trips.trip_drafts
  for each row execute function trips.trip_drafts_reject_jwt_planner_forge();

create or replace function trips.trip_drafts_reject_jwt_planner_mutate()
returns trigger
language plpgsql
as $$
begin
  if current_setting('role', true) = 'helm_authenticated' then
    if old.planner_source is distinct from new.planner_source
       or old.plan_version is distinct from new.plan_version
       or old.estimate_snapshot_id is distinct from new.estimate_snapshot_id
       or old.planner_versions is distinct from new.planner_versions
       or old.selected_check_in is distinct from new.selected_check_in
       or old.selected_check_out is distinct from new.selected_check_out
       or old.preview_session_id is distinct from new.preview_session_id
       or (old.planner_source is null and new.planner_source is not null)
    then
      raise exception 'JWT callers cannot modify planner-managed draft metadata'
        using errcode = '42501';
    end if;
    if old.planner_source is not null then
      raise exception 'Planner-managed drafts must be updated through planner APIs'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trip_drafts_reject_jwt_planner_mutate_upd on trips.trip_drafts;
create trigger trip_drafts_reject_jwt_planner_mutate_upd
  before update on trips.trip_drafts
  for each row execute function trips.trip_drafts_reject_jwt_planner_mutate();

-- ---------------------------------------------------------------------------
-- Itinerary: JWT cannot write rows on planner-managed drafts
-- ---------------------------------------------------------------------------
create or replace function trips.itinerary_reject_jwt_planner_write()
returns trigger
language plpgsql
as $$
declare
  draft_id uuid;
  src text;
begin
  if current_setting('role', true) is distinct from 'helm_authenticated' then
    return coalesce(new, old);
  end if;

  if tg_table_name = 'itinerary_days' then
    draft_id := coalesce(new.draft_id, old.draft_id);
  else
    select d.draft_id into draft_id
    from trips.itinerary_days d
    where d.id = coalesce(new.day_id, old.day_id);
  end if;

  select planner_source into src
  from trips.trip_drafts
  where id = draft_id;

  if src is not null then
    raise exception 'JWT callers cannot modify itinerary on planner-managed drafts'
      using errcode = '42501';
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists itinerary_days_reject_jwt_planner on trips.itinerary_days;
create trigger itinerary_days_reject_jwt_planner
  before insert or update or delete on trips.itinerary_days
  for each row execute function trips.itinerary_reject_jwt_planner_write();

drop trigger if exists itinerary_items_reject_jwt_planner on trips.itinerary_items;
create trigger itinerary_items_reject_jwt_planner
  before insert or update or delete on trips.itinerary_items
  for each row execute function trips.itinerary_reject_jwt_planner_write();
