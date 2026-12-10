-- Bangkok curated seed: quality_hold lifecycle + expanded dining/activity curation categories.
-- Additive only. Traveler visibility remains published-only.

do $$ begin
  alter type catalog.lifecycle_status add value if not exists 'quality_hold';
exception when duplicate_object then null;
end $$;

-- Dining curation: editorial categories beyond the Phuket shortlist.
alter table catalog.place_dining_categories
  drop constraint if exists place_dining_categories_known;
alter table catalog.place_dining_categories
  add constraint place_dining_categories_known check (
    category in (
      'must_visit',
      'instagrammable_best_views',
      'hidden_gem',
      'local_favorites',
      'best_value',
      'luxury_experience'
    )
  );

-- Activity curation: shared editorial values for destination reuse.
alter table catalog.experience_curation_categories
  drop constraint if exists experience_curation_categories_known;
alter table catalog.experience_curation_categories
  add constraint experience_curation_categories_known check (
    category in (
      'must_visit',
      'must_do_experience',
      'instagrammable_scenic',
      'hidden_gem',
      'local_favorites',
      'best_value',
      'luxury_experience'
    )
  );
