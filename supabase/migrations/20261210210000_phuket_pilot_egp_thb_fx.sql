-- Phuket pilot FX so all-in generate can convert THB catalog quotes ↔ EGP traveler display.
-- Local/demo planning rates only — not a live market feed.
insert into pricing.currencies (code, name_en, name_ar, minor_units)
values
  ('EGP', 'Egyptian Pound', 'جنيه مصري', 2),
  ('THB', 'Thai Baht', 'بات تايلاندي', 2)
on conflict (code) do nothing;

insert into pricing.fx_references (
  base_currency, quote_currency, rate, effective_on, source, notes
) values
  (
    'THB', 'EGP', 1.5, '2026-01-01', 'staff_approved_sheet',
    'Phuket pilot local sheet rate — planning FX only; confirm before live checkout'
  ),
  (
    'EGP', 'THB', 0.66666667, '2026-01-01', 'staff_approved_sheet',
    'Phuket pilot inverse of THB→EGP 1.5 — planning FX only; confirm before live checkout'
  )
on conflict (base_currency, quote_currency, effective_on, source) do update
  set rate = excluded.rate,
      is_active = true,
      notes = excluded.notes,
      approved_at = now();
