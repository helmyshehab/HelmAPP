-- Keep provisional supplier fares away from verified planner reference rates.
create table if not exists planner.thailand_expansion_seed (
  version text not null,
  kind text not null check (kind in ('place', 'airport_transfer')),
  source_id text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  primary key (version, kind, source_id)
);
alter table planner.thailand_expansion_seed enable row level security;
alter table planner.thailand_expansion_seed force row level security;
revoke all on planner.thailand_expansion_seed from public, helm_authenticated, helm_anon;
alter table catalog.accommodation_candidates
  drop constraint if exists accommodation_candidates_destination_slug_check;
alter table catalog.accommodation_candidates
  add constraint accommodation_candidates_destination_slug_check
  check (destination_slug in ('bangkok', 'phuket', 'krabi'));
