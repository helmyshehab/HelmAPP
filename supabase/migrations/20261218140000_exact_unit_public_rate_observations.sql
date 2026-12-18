-- Exact-unit public rate observations on pricing.rate_observations.
-- catalog.accommodation_price_observations stays property-level candidate enrichment.
-- Existing rows keep observation_scope = 'legacy' and their monthly-profile behavior.
-- Every non-legacy row is research evidence: it can never be comparable, so
-- pricing.derive_sampled_monthly_profile (which reads only is_comparable rows) never uses it.

alter table pricing.rate_observations
  add column if not exists observation_scope text not null default 'legacy',
  add column if not exists rate_plan_name text null,
  add column if not exists check_in date null,
  add column if not exists check_out date null,
  add column if not exists adults integer null,
  add column if not exists children integer null,
  add column if not exists observed_at timestamptz null,
  add column if not exists resolved_source_url text null,
  add column if not exists displayed_subtotal numeric(18, 6) null,
  add column if not exists tax_and_service_amount numeric(18, 6) null,
  add column if not exists displayed_total numeric(18, 6) null,
  add column if not exists mandatory_fee_completeness text not null default 'unknown',
  add column if not exists availability_shown text null,
  add column if not exists optional_extras jsonb not null default '[]'::jsonb,
  add column if not exists refundable_deposits jsonb not null default '[]'::jsonb,
  add column if not exists terms jsonb not null default '{}'::jsonb;

alter table pricing.rate_observations
  drop constraint if exists rate_observations_scope_known,
  drop constraint if exists rate_observations_fee_completeness_known,
  drop constraint if exists rate_observations_party_valid,
  drop constraint if exists rate_observations_displayed_amounts_valid,
  drop constraint if exists rate_observations_stay_window_valid,
  drop constraint if exists rate_observations_public_never_comparable,
  drop constraint if exists rate_observations_exact_stay_complete,
  drop constraint if exists rate_observations_evidence_shape;

alter table pricing.rate_observations
  add constraint rate_observations_scope_known check (
    observation_scope in ('legacy', 'exact_unit_stay', 'undated', 'monthly_median', 'property_level')
  ),
  add constraint rate_observations_fee_completeness_known check (
    mandatory_fee_completeness in ('complete', 'incomplete', 'unknown')
  ),
  add constraint rate_observations_party_valid check (
    (adults is null or adults > 0) and (children is null or children >= 0)
  ),
  add constraint rate_observations_displayed_amounts_valid check (
    (displayed_subtotal is null or displayed_subtotal >= 0)
    and (tax_and_service_amount is null or tax_and_service_amount >= 0)
    and (displayed_total is null or displayed_total >= 0)
  ),
  add constraint rate_observations_stay_window_valid check (
    (check_in is null and check_out is null)
    or (check_in is not null and check_out is not null and check_out > check_in)
  ),
  add constraint rate_observations_public_never_comparable check (
    observation_scope = 'legacy'
    or (is_comparable = false and noncomparable_reason is not null)
  ),
  add constraint rate_observations_exact_stay_complete check (
    observation_scope <> 'exact_unit_stay'
    or (
      check_in is not null
      and check_out is not null
      and adults is not null
      and children is not null
      and observed_at is not null
      and (source_url is not null or source_ref is not null)
      and displayed_total is not null
      and price_unit = 'per_stay'
      and amount = displayed_total
    )
  ),
  add constraint rate_observations_evidence_shape check (
    jsonb_typeof(optional_extras) = 'array'
    and jsonb_typeof(refundable_deposits) = 'array'
    and jsonb_typeof(terms) = 'object'
  );

create index if not exists idx_rate_observations_unit_stay
  on pricing.rate_observations (accommodation_unit_id, check_in, check_out, adults, children, observed_at desc)
  where observation_scope <> 'legacy';
