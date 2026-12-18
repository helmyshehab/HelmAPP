-- Eligibility evidence for public rate observations on pricing.rate_observations:
-- rate access, displayed guest count, conflicting mandatory-fee statements, and rate-plan restrictions.
-- Legacy rows keep their defaults and their monthly-profile behavior. Public observations stay
-- non-comparable (rate_observations_public_never_comparable is unchanged).
-- Windows are half-open: [start, end). Booking windows are calendar dates in booking_window_timezone,
-- the IANA zone established by the rate source. Evidence text must contain a non-whitespace character.

create or replace function pricing.is_known_timezone(tz text)
returns boolean
language plpgsql
stable
as $$
begin
  if tz is null or tz !~ '\S' then
    return false;
  end if;
  perform now() at time zone tz;
  return true;
exception when invalid_parameter_value then
  return false;
end;
$$;

alter table pricing.rate_observations
  add column if not exists rate_access text not null default 'unknown',
  add column if not exists rate_access_statement text null,
  add column if not exists rate_access_source_url text null,
  add column if not exists displayed_guest_count integer null,
  add column if not exists fee_statements jsonb not null default '[]'::jsonb,
  add column if not exists rate_restriction_status text not null default 'unverified',
  add column if not exists rate_restriction_statement text null,
  add column if not exists rate_restriction_source_url text null,
  add column if not exists min_stay_nights integer null,
  add column if not exists booking_window_start date null,
  add column if not exists booking_window_end date null,
  add column if not exists booking_window_timezone text null,
  add column if not exists travel_window_start date null,
  add column if not exists travel_window_end date null,
  add column if not exists offer_expires_at timestamptz null,
  add column if not exists bundled_services jsonb not null default '[]'::jsonb,
  add column if not exists is_package boolean not null default false;

alter table pricing.rate_observations
  drop constraint if exists rate_observations_scope_known,
  drop constraint if exists rate_observations_fee_completeness_known,
  drop constraint if exists rate_observations_rate_access_known,
  drop constraint if exists rate_observations_rate_access_evidence,
  drop constraint if exists rate_observations_guest_count_valid,
  drop constraint if exists rate_observations_guest_count_stay_complete,
  drop constraint if exists rate_observations_fee_statements_shape,
  drop constraint if exists rate_observations_fee_conflict_evidence,
  drop constraint if exists rate_observations_evidence_text_not_blank,
  drop constraint if exists rate_observations_restriction_status_known,
  drop constraint if exists rate_observations_restriction_evidence,
  drop constraint if exists rate_observations_booking_window_timezone_valid,
  drop constraint if exists rate_observations_restriction_values_valid;

alter table pricing.rate_observations
  add constraint rate_observations_scope_known check (
    observation_scope in (
      'legacy', 'exact_unit_stay', 'unit_stay_guest_count', 'undated', 'monthly_median', 'property_level'
    )
  ),
  add constraint rate_observations_fee_completeness_known check (
    mandatory_fee_completeness in ('complete', 'incomplete', 'unknown', 'conflict')
  ),
  add constraint rate_observations_rate_access_known check (
    rate_access in ('public', 'members_only', 'unknown')
  ),
  add constraint rate_observations_rate_access_evidence check (
    rate_access = 'unknown'
    or (coalesce(rate_access_statement ~ '\S', false) and coalesce(rate_access_source_url ~ '\S', false))
  ),
  add constraint rate_observations_guest_count_valid check (
    displayed_guest_count is null
    or (
      displayed_guest_count > 0
      and (adults is null or children is null or displayed_guest_count = adults + children)
    )
  ),
  -- A displayed guest count without its adult/child breakdown is never an exact stay.
  add constraint rate_observations_guest_count_stay_complete check (
    observation_scope <> 'unit_stay_guest_count'
    or (
      check_in is not null
      and check_out is not null
      and displayed_guest_count is not null
      and adults is null
      and children is null
      and observed_at is not null
      and (source_url is not null or source_ref is not null)
      and displayed_total is not null
      and price_unit = 'per_stay'
      and amount = displayed_total
    )
  ),
  add constraint rate_observations_fee_statements_shape check (
    jsonb_typeof(fee_statements) = 'array'
    and not jsonb_path_exists(
      fee_statements,
      '$[*] ? (@.type() != "object" || !exists(@.statement) || !exists(@.sourceUrl) || @.statement.type() != "string" || @.sourceUrl.type() != "string" || @.statement like_regex "^[[:space:]]*$" || @.sourceUrl like_regex "^[[:space:]]*$")'
    )
  ),
  -- Missing or blank evidence must be null, not an empty string.
  add constraint rate_observations_evidence_text_not_blank check (
    (rate_access_statement is null or rate_access_statement ~ '\S')
    and (rate_access_source_url is null or rate_access_source_url ~ '\S')
    and (rate_restriction_statement is null or rate_restriction_statement ~ '\S')
    and (rate_restriction_source_url is null or rate_restriction_source_url ~ '\S')
  ),
  add constraint rate_observations_fee_conflict_evidence check (
    mandatory_fee_completeness <> 'conflict' or jsonb_array_length(fee_statements) >= 2
  ),
  add constraint rate_observations_restriction_status_known check (
    rate_restriction_status in ('verified', 'unverified', 'conflict')
  ),
  add constraint rate_observations_restriction_evidence check (
    rate_restriction_status = 'unverified'
    or (coalesce(rate_restriction_statement ~ '\S', false) and coalesce(rate_restriction_source_url ~ '\S', false))
  ),
  add constraint rate_observations_booking_window_timezone_valid check (
    booking_window_timezone is null or pricing.is_known_timezone(booking_window_timezone)
  ),
  add constraint rate_observations_restriction_values_valid check (
    (min_stay_nights is null or min_stay_nights > 0)
    and (booking_window_start is null or booking_window_end is null or booking_window_end > booking_window_start)
    and (travel_window_start is null or travel_window_end is null or travel_window_end > travel_window_start)
    and jsonb_typeof(bundled_services) = 'array'
    and not jsonb_path_exists(bundled_services, '$[*] ? (@.type() != "string")')
  );
