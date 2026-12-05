-- Prompt 6 concurrency: multiple usable preview tokens per session + claim rows.
-- Additive only.

create table if not exists planner.preview_session_tokens (
  token_hash text primary key,
  preview_session_id uuid not null
    references planner.preview_sessions(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint preview_session_tokens_hash_len check (char_length(token_hash) between 32 and 128)
);

create index if not exists idx_preview_session_tokens_session
  on planner.preview_session_tokens (preview_session_id);

insert into planner.preview_session_tokens (token_hash, preview_session_id)
select token_hash, id
from planner.preview_sessions
on conflict (token_hash) do nothing;

alter table planner.preview_sessions
  add column if not exists status text not null default 'ready';

alter table planner.preview_sessions
  drop constraint if exists preview_sessions_status_check;
alter table planner.preview_sessions
  add constraint preview_sessions_status_check
  check (status in ('pending', 'ready', 'failed'));

create table if not exists planner.client_request_claims (
  user_id uuid not null references identity.user_accounts(id) on delete cascade,
  client_request_key text not null,
  request_fingerprint text not null,
  status text not null default 'generating',
  preview_session_id uuid null
    references planner.preview_sessions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, client_request_key),
  constraint client_request_claims_key_len
    check (char_length(client_request_key) between 8 and 128),
  constraint client_request_claims_status_check
    check (status in ('generating', 'ready', 'failed'))
);

alter table planner.preview_session_tokens enable row level security;
alter table planner.preview_session_tokens force row level security;
alter table planner.client_request_claims enable row level security;
alter table planner.client_request_claims force row level security;

revoke all on planner.preview_session_tokens from public, helm_authenticated;
revoke all on planner.client_request_claims from public, helm_authenticated;
