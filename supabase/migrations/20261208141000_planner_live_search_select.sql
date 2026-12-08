-- Store original request + alternate plan snapshots for owner-scoped selection.
alter table planner.live_search_sessions
  add column if not exists request_payload jsonb null;

alter table planner.live_search_sessions
  add column if not exists input_fingerprint text null;

alter table planner.live_search_sessions
  add column if not exists alternate_plans jsonb not null default '{}'::jsonb;

alter table planner.live_search_sessions
  drop constraint if exists live_search_sessions_request_payload_object;
alter table planner.live_search_sessions
  add constraint live_search_sessions_request_payload_object
  check (request_payload is null or jsonb_typeof(request_payload) = 'object');

alter table planner.live_search_sessions
  drop constraint if exists live_search_sessions_alternate_plans_object;
alter table planner.live_search_sessions
  add constraint live_search_sessions_alternate_plans_object
  check (jsonb_typeof(alternate_plans) = 'object');
