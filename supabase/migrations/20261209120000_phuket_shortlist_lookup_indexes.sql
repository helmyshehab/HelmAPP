-- Shortlist lookups filter published places by destination, and transfer rates by airport and party.
-- Existing indexes lead with place or area, so catalog growth would scan those filters.

create index if not exists idx_places_destination_published
  on catalog.places (destination_id)
  where lifecycle_status = 'published';

create index if not exists idx_area_transfer_rates_airport_party
  on planner.airport_area_transfer_rates (airport, quoted_adults, area_id);
