-- EGP demo rates are explicit staff-managed inputs. Existing quotes retain their snapshots.
create table if not exists catalog.place_demo_rates (
  place_id uuid primary key references catalog.places(id) on delete cascade,
  amount_egp integer not null check (amount_egp between 0 and 1000000),
  updated_by uuid,
  updated_at timestamptz not null default statement_timestamp()
);

create table if not exists catalog.flight_demo_rates (
  code text primary key,
  country_code char(2) not null references geo.countries(code),
  label text not null,
  amount_egp integer not null check (amount_egp between 0 and 1000000),
  updated_by uuid,
  updated_at timestamptz not null default statement_timestamp()
);

alter table catalog.place_demo_rates enable row level security;
alter table catalog.flight_demo_rates enable row level security;

insert into catalog.flight_demo_rates (code, country_code, label, amount_egp)
values ('thailand-economy-demo', 'TH', 'Thailand illustrative economy flight', 16000),
       ('economy-example', 'ID', 'Bali illustrative economy flight', 18500),
       ('flexible-example', 'ID', 'Bali illustrative flexible flight', 26500)
on conflict (code) do nothing;

-- Illustrative fixtures for the pilot. Staff changes take precedence on re-apply.
insert into catalog.place_demo_rates (place_id, amount_egp)
select p.id, fixture.amount_egp
from (values
  ('bangkok', 'bangkok-okura-prestige', 6400),
  ('bangkok', 'bangkok-four-seasons-bangkok', 11500),
  ('phuket', 'phuket-katathani', 6800),
  ('phuket', 'phuket-marriott-phuket', 7800),
  ('phuket', 'phuket-anantara-mai-khao', 10300),
  ('bangkok', 'bangkok-blue-elephant-cooking', 1800),
  ('bangkok', 'bangkok-muay-thai-rajadamnern', 1700)
) as fixture(area, slug, amount_egp)
join catalog.destinations d on d.slug = fixture.area and d.country_code = 'TH'
join catalog.places p on p.destination_id = d.id and p.slug = fixture.slug
on conflict (place_id) do nothing;
