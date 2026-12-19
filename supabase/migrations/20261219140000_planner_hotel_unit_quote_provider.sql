-- Exact-unit hotel quotes share the short-lived quote evidence store under their own provider.
-- Additive only: existing google_hotels and google_flights rows are unchanged.

alter table planner.provider_quote_evidence
  drop constraint if exists provider_quote_evidence_provider_check,
  add constraint provider_quote_evidence_provider_check
    check (provider in ('google_hotels', 'google_flights', 'hotel_unit_rates'));
