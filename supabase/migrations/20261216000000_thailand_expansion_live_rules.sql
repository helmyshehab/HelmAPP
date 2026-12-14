-- Staff-owned configuration, dated confirmations, and immutable checkout snapshots.
create table if not exists planner.thailand_live_route_rules (
  route_key text primary key,
  rules jsonb not null check (jsonb_typeof(rules) = 'object')
);

create table if not exists planner.thailand_live_supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  route_key text not null references planner.thailand_live_route_rules(route_key),
  service_key text not null,
  service_date date not null,
  adults integer not null check (adults > 0),
  total_minor integer not null check (total_minor > 0),
  currency char(3) not null references pricing.currencies(code),
  source_ref text not null check (length(trim(source_ref)) > 0),
  confirmed_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > confirmed_at)
);
create index if not exists thailand_live_supplier_quotes_lookup on planner.thailand_live_supplier_quotes
  (route_key, adults, service_date, service_key, confirmed_at desc);

create table if not exists planner.thailand_live_package_quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  selection_hash text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  expires_at timestamptz not null
);
create index if not exists thailand_live_package_quotes_expiry
  on planner.thailand_live_package_quotes(expires_at);

alter table planner.thailand_live_route_rules enable row level security;
alter table planner.thailand_live_supplier_quotes enable row level security;
alter table planner.thailand_live_package_quotes enable row level security;
revoke all on planner.thailand_live_route_rules, planner.thailand_live_supplier_quotes,
  planner.thailand_live_package_quotes from public, helm_authenticated, helm_anon;

insert into planner.thailand_live_route_rules(route_key, rules) values ('bkk-kbv-hkt', '{
  "origin":"CAI", "maxMinutes":1320, "fastMinutes":1080, "minBangkokArrival":"06:00",
  "maxThailandArrival":"18:00", "hotelUpgradePercent":15, "fxMaxAgeDays":14,
  "segments":[
    {"city":"bangkok","arrivalAirport":"BKK","departureAirport":"BKK","hotels":[
      {"id":"s-box","slug":"s-box-sukhumvit-hotel","zone":"asok-nana"}]},
    {"city":"krabi","arrivalAirport":"KBV","departureAirport":"KBV","hotels":[
      {"id":"seabass","slug":"krabi-seabass-hotel","zone":"krabi-town"}]},
    {"city":"phuket","arrivalAirport":"HKT","departureAirport":"HKT","hotels":[
      {"id":"peranakan-boutique","slug":"peranakan-boutique-hotel","zone":"phuket-town"},
      {"id":"marina-phuket","slug":"the-marina-phuket-hotel","zone":"patong"}]}
  ],
  "intercity":{"from":"krabi","to":"phuket","mode":"ferry"},
  "activities":[
    {"id":"bangkok-muay-thai","city":"bangkok","name":"Rajadamnern Stadium Muay Thai","start":"16:30","end":"22:30","rank":3},
    {"id":"emerald-pool","city":"krabi","name":"Emerald Pool and hot springs tour","start":"07:45","end":"15:00","rank":2},
    {"id":"phuket-james-bond","city":"phuket","name":"James Bond, Phang Nga Bay and Hong Island","start":"07:30","end":"18:30","rank":1},
    {"id":"phuket-phi-phi","city":"phuket","name":"Maya Bay, Phi Phi and Bamboo Island","start":"07:00","end":"18:00","rank":2}
  ],
  "gateAttractions":[
    {"slug":"golden-mount-wat-saket","offer_code":"entry","rank":1},
    {"slug":"wat-arun","offer_code":"foreigner-entry","rank":2},
    {"slug":"wat-pho","offer_code":"foreigner-entry","rank":3}
  ]
}'::jsonb) on conflict do nothing;
