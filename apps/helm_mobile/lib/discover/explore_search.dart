/// Explore search filters, interest evidence, and result shaping.
///
/// Query plans stay on public catalog parameters. Unions are fully paged by
/// the loader, then deduped and sorted here. A single response page is never
/// treated as the whole catalog.
library;

import '../build/trip_gen/trip_answers.dart';
import '../build/trip_gen/trip_preview_draft.dart';
import 'cover_alt.dart';
import 'destination_list_item.dart';
import 'place_list_item.dart';

/// Interests offered in Explore search. Adventure is included because published
/// destination tags and place subcategories use that vocabulary.
const exploreSearchInterests = <TripInterest>[
  TripInterest.culture,
  TripInterest.nature,
  TripInterest.food,
  TripInterest.nightlife,
  TripInterest.adventure,
];

/// Place list order. `updated` is intentionally absent.
enum ExplorePlaceSort { name, rating }

/// Grouped place categories for the "What are you looking for?" tiles.
enum ExploreLookingFor {
  stays,
  dining,
  activities,
  attractions,
  nightlife,
  transport,
}

const exploreLookingForCategories = <ExploreLookingFor, List<String>>{
  ExploreLookingFor.stays: ['accommodation'],
  ExploreLookingFor.dining: ['restaurant', 'cafe'],
  ExploreLookingFor.activities: ['activity'],
  ExploreLookingFor.attractions: ['attraction'],
  ExploreLookingFor.nightlife: ['nightlife', 'bar', 'beach_club'],
  ExploreLookingFor.transport: ['transport'],
};

const exploreLookingForLabels = <ExploreLookingFor, String>{
  ExploreLookingFor.stays: 'Stays',
  ExploreLookingFor.dining: 'Dining',
  ExploreLookingFor.activities: 'Activities',
  ExploreLookingFor.attractions: 'Attractions',
  ExploreLookingFor.nightlife: 'Nightlife',
  ExploreLookingFor.transport: 'Transportation',
};

/// A human preference backed by published tags or subcategories.
///
/// Aliases inside one preference are OR. Separate preferences are AND.
/// Neighborhood tags are not preferences.
class ExplorePreference {
  const ExplorePreference({
    required this.id,
    required this.label,
    required this.destinationTags,
    required this.placeTags,
    this.placeSubcategories = const {},
    required this.groups,
  });

  final String id;
  final String label;
  final Set<String> destinationTags;
  final Set<String> placeTags;
  final Set<String> placeSubcategories;
  final Set<ExploreLookingFor> groups;
}

const explorePreferences = <ExplorePreference>[
  ExplorePreference(
    id: 'beach',
    label: 'Beach',
    destinationTags: {'beach'},
    placeTags: {'beach'},
    placeSubcategories: {'beach_natural'},
    groups: {
      ExploreLookingFor.stays,
      ExploreLookingFor.activities,
      ExploreLookingFor.attractions,
      ExploreLookingFor.nightlife,
    },
  ),
  ExplorePreference(
    id: 'family',
    label: 'Family friendly',
    destinationTags: {'family'},
    placeTags: {'family'},
    placeSubcategories: {'family_activity'},
    groups: {ExploreLookingFor.stays, ExploreLookingFor.activities},
  ),
  ExplorePreference(
    id: 'shopping',
    label: 'Shopping',
    destinationTags: {'shopping'},
    placeTags: {'shopping'},
    groups: {ExploreLookingFor.attractions},
  ),
  ExplorePreference(
    id: 'wellness',
    label: 'Wellness',
    destinationTags: {'wellness'},
    placeTags: {'wellness'},
    placeSubcategories: {'spa', 'yoga_studio', 'yoga_class'},
    groups: {ExploreLookingFor.stays, ExploreLookingFor.activities},
  ),
  ExplorePreference(
    id: 'diving',
    label: 'Diving',
    destinationTags: {'diving'},
    placeTags: {'diving'},
    placeSubcategories: {'diving'},
    groups: {ExploreLookingFor.activities},
  ),
  ExplorePreference(
    id: 'snorkeling',
    label: 'Snorkeling',
    destinationTags: {'snorkeling'},
    placeTags: {'snorkeling', 'snorkel'},
    placeSubcategories: {'snorkel'},
    groups: {ExploreLookingFor.activities},
  ),
  ExplorePreference(
    id: 'surfing',
    label: 'Surfing',
    destinationTags: {'surf'},
    placeTags: {'surf'},
    groups: {ExploreLookingFor.activities},
  ),
  ExplorePreference(
    id: 'day_trips',
    label: 'Day trips',
    destinationTags: {'day_trips'},
    placeTags: {'day_trips'},
    groups: {ExploreLookingFor.activities},
  ),
  ExplorePreference(
    id: 'islands',
    label: 'Islands',
    destinationTags: {'islands'},
    placeTags: {'islands'},
    placeSubcategories: {'island'},
    groups: {ExploreLookingFor.activities, ExploreLookingFor.attractions},
  ),
  ExplorePreference(
    id: 'jungle',
    label: 'Jungle',
    destinationTags: {'jungle'},
    placeTags: {'jungle'},
    groups: {ExploreLookingFor.activities, ExploreLookingFor.attractions},
  ),
  ExplorePreference(
    id: 'sunset',
    label: 'Sunset',
    destinationTags: {'sunset'},
    placeTags: {'sunset'},
    groups: {ExploreLookingFor.attractions, ExploreLookingFor.nightlife},
  ),
  ExplorePreference(
    id: 'rice_terraces',
    label: 'Rice terraces',
    destinationTags: {'rice_terraces'},
    placeTags: {'rice_terraces'},
    groups: {ExploreLookingFor.activities, ExploreLookingFor.attractions},
  ),
  ExplorePreference(
    id: 'temples',
    label: 'Temples',
    destinationTags: {'temple', 'temples'},
    placeTags: {'temple', 'temples'},
    placeSubcategories: {'temple_viewpoint'},
    groups: {ExploreLookingFor.attractions},
  ),
  ExplorePreference(
    id: 'villas',
    label: 'Villas',
    destinationTags: {'villas'},
    placeTags: {'villas', 'villa'},
    placeSubcategories: {'villa', 'luxury_villa_resort'},
    groups: {ExploreLookingFor.stays},
  ),
];

final explorePreferenceById = <String, ExplorePreference>{
  for (final preference in explorePreferences) preference.id: preference,
};

/// Tags that name a neighborhood or coast rather than a preference.
const exploreGeographicTags = <String>{
  'ao_nang',
  'batu_bolong',
  'berawa',
  'bukit',
  'railay',
  'kayu_aya',
  'maya_bay',
  'old_town',
  'pererenan',
  'petitenget',
  'seminyak_beach',
  'gulf',
  'city',
};

class ExploreSearchFilters {
  const ExploreSearchFilters({
    this.interests = const {},
    this.lookingFor,
    this.category,
    this.countryCode,
    this.destinationSlug,
    this.subcategory,
    this.tags = const {},
    this.preferences = const {},
    this.helmsPicks = false,
    this.minRating,
    this.sort = ExplorePlaceSort.name,
  });

  static const empty = ExploreSearchFilters();

  final Set<TripInterest> interests;
  final ExploreLookingFor? lookingFor;

  /// Single catalog category. A [lookingFor] group takes precedence.
  final String? category;
  final String? countryCode;
  final String? destinationSlug;
  final String? subcategory;

  /// Selected tag slugs. Combined with AND.
  final Set<String> tags;

  /// Preference ids. OR within each preference, AND across preferences.
  final Set<String> preferences;
  final bool helmsPicks;
  final double? minRating;
  final ExplorePlaceSort sort;

  bool get isEmpty => activeCount == 0;

  Set<String> get effectiveCategories {
    if (lookingFor != null) {
      return exploreLookingForCategories[lookingFor]!.toSet();
    }
    final single = category?.trim();
    if (single != null && single.isNotEmpty) return {single};
    return const {};
  }

  bool get accommodationOnly {
    final categories = effectiveCategories;
    return categories.length == 1 && categories.single == 'accommodation';
  }

  int get activeCount {
    var count = interests.length + tags.length + preferences.length;
    if (lookingFor != null || (category != null && category!.trim().isNotEmpty)) {
      count++;
    }
    if (countryCode != null) count++;
    if (destinationSlug != null) count++;
    if (subcategory != null) count++;
    if (helmsPicks) count++;
    if (minRating != null) count++;
    if (sort == ExplorePlaceSort.rating) count++;
    return count;
  }

  ExploreSearchFilters copyWith({
    Set<TripInterest>? interests,
    Object? lookingFor = _unset,
    Object? category = _unset,
    Object? countryCode = _unset,
    Object? destinationSlug = _unset,
    Object? subcategory = _unset,
    Set<String>? tags,
    Set<String>? preferences,
    bool? helmsPicks,
    Object? minRating = _unset,
    ExplorePlaceSort? sort,
  }) {
    return ExploreSearchFilters(
      interests: interests ?? this.interests,
      lookingFor: identical(lookingFor, _unset)
          ? this.lookingFor
          : lookingFor as ExploreLookingFor?,
      category: identical(category, _unset) ? this.category : category as String?,
      countryCode: identical(countryCode, _unset)
          ? this.countryCode
          : countryCode as String?,
      destinationSlug: identical(destinationSlug, _unset)
          ? this.destinationSlug
          : destinationSlug as String?,
      subcategory: identical(subcategory, _unset)
          ? this.subcategory
          : subcategory as String?,
      tags: tags ?? this.tags,
      preferences: preferences ?? this.preferences,
      helmsPicks: helmsPicks ?? this.helmsPicks,
      minRating:
          identical(minRating, _unset) ? this.minRating : minRating as double?,
      sort: sort ?? this.sort,
    );
  }
}

const _unset = Object();

/// How a place interest is observed in the published catalog.
class ExploreInterestEvidence {
  const ExploreInterestEvidence({
    required this.destinationTags,
    required this.placeCategories,
    required this.placeSubcategories,
    required this.placeTags,
  });

  final Set<String> destinationTags;
  final Set<String> placeCategories;
  final Set<String> placeSubcategories;
  final Set<String> placeTags;
}

/// Evidence taken from published staging tags and subcategories.
///
/// Place categories are used only where the category itself is the interest
/// (food, nightlife). Culture, nature, and adventure stay on exact tags and
/// subcategories so a shared category such as `activity` does not pull in
/// unrelated places.
ExploreInterestEvidence exploreInterestEvidence(TripInterest interest) {
  switch (interest) {
    case TripInterest.culture:
      return const ExploreInterestEvidence(
        destinationTags: {'culture', 'temple', 'temples', 'heritage'},
        placeCategories: {},
        placeSubcategories: {
          'cultural',
          'heritage_district',
          'temple_viewpoint',
        },
        placeTags: {'culture', 'temple', 'temples', 'heritage'},
      );
    case TripInterest.nature:
      return const ExploreInterestEvidence(
        destinationTags: {
          'nature',
          'wellness',
          'beach',
          'cliffs',
          'surf',
          'jungle',
          'wildlife',
        },
        placeCategories: {},
        placeSubcategories: {
          'beach_natural',
          'spa',
          'yoga_studio',
          'yoga_class',
        },
        placeTags: {
          'nature',
          'wellness',
          'beach',
          'cliffs',
          'surf',
          'jungle',
          'wildlife',
        },
      );
    case TripInterest.food:
      return const ExploreInterestEvidence(
        destinationTags: {'food', 'dining', 'cafes', 'cafe'},
        placeCategories: {'restaurant', 'cafe'},
        placeSubcategories: {
          'cooking_class',
          'all_day_casual',
          'plant_based',
        },
        placeTags: {'food', 'dining', 'cafe', 'cafes', 'cooking'},
      );
    case TripInterest.nightlife:
      return const ExploreInterestEvidence(
        destinationTags: {'nightlife', 'beach_clubs', 'beach_club'},
        placeCategories: {'nightlife', 'bar', 'beach_club'},
        placeSubcategories: {
          'beach_party',
          'nightclub',
          'nightlife_strip',
          'cliff_club_nightlife',
          'cabaret_district',
          'beach_bar',
          'live_music_bar',
          'rooftop_bar',
          'champagne_bar',
          'lounge_bar',
        },
        placeTags: {
          'nightlife',
          'beach_club',
          'beach_clubs',
          'bar',
          'sunset',
          'nightclub',
        },
      );
    case TripInterest.adventure:
      return const ExploreInterestEvidence(
        destinationTags: {'adventure'},
        placeCategories: {},
        placeSubcategories: {'kayak', 'snorkel', 'diving', 'island_tour'},
        placeTags: {
          'adventure',
          'kayak',
          'snorkel',
          'diving',
          'snorkeling',
          'rafting',
          'trek',
        },
      );
  }
}

/// Destinations have country, featured, tags, and slug. They have no place
/// category, subcategory, or rating.
bool destinationsAcceptFilters(ExploreSearchFilters filters) {
  if (filters.effectiveCategories.isNotEmpty || filters.subcategory != null) {
    return false;
  }
  if (filters.minRating != null || filters.sort == ExplorePlaceSort.rating) {
    return false;
  }
  return true;
}

/// Places can carry every Explore filter. Rating constraints require
/// accommodation; otherwise the rating filter would be dropped.
bool placesAcceptFilters(ExploreSearchFilters filters) {
  final ratingActive =
      filters.minRating != null || filters.sort == ExplorePlaceSort.rating;
  if (ratingActive && !filters.accommodationOnly) return false;
  return true;
}

/// Packages have a destination, titles, and summaries. They have no category,
/// tag, featured flag, or rating.
bool packagesAcceptFilters(ExploreSearchFilters filters) {
  if (filters.effectiveCategories.isNotEmpty || filters.subcategory != null) {
    return false;
  }
  if (filters.tags.isNotEmpty || filters.preferences.isNotEmpty || filters.helmsPicks) {
    return false;
  }
  if (filters.minRating != null || filters.sort == ExplorePlaceSort.rating) {
    return false;
  }
  return true;
}

class PlaceSearchQuery {
  const PlaceSearchQuery({
    this.category,
    this.subcategory,
    this.tag,
    this.country,
    this.destinationSlug,
    this.q,
    this.featured,
    this.minRating,
    this.sort = 'name',
  });

  final String? category;
  final String? subcategory;
  final String? tag;
  final String? country;
  final String? destinationSlug;
  final String? q;
  final bool? featured;
  final double? minRating;
  final String sort;

  PlaceSearchQuery copyWith({
    Object? category = _unset,
    Object? subcategory = _unset,
    Object? tag = _unset,
  }) {
    return PlaceSearchQuery(
      category: identical(category, _unset) ? this.category : category as String?,
      subcategory: identical(subcategory, _unset)
          ? this.subcategory
          : subcategory as String?,
      tag: identical(tag, _unset) ? this.tag : tag as String?,
      country: country,
      destinationSlug: destinationSlug,
      q: q,
      featured: featured,
      minRating: minRating,
      sort: sort,
    );
  }
}

enum PlaceFetchMode { single, union, intersect }

class PlaceFetchPlan {
  const PlaceFetchPlan({
    required this.mode,
    required this.queries,
    this.intersect = const [],
    this.andUnions = const [],
    this.applicable = true,
  });

  /// Nothing to query. The places section is omitted or empty on purpose.
  const PlaceFetchPlan.skipped()
      : mode = PlaceFetchMode.single,
        queries = const [],
        intersect = const [],
        andUnions = const [],
        applicable = false;

  final PlaceFetchMode mode;

  /// `single`: one query. `union`: OR these queries. `intersect`: AND these queries.
  final List<PlaceSearchQuery> queries;

  /// Extra full result sets that AND with [queries] after a union.
  final List<PlaceSearchQuery> intersect;

  /// Each inner list is OR. The lists themselves are AND.
  final List<List<PlaceSearchQuery>> andUnions;

  final bool applicable;

  bool get isEmptyMatch => applicable && queries.isEmpty;
}

PlaceSearchQuery _basePlaceQuery(ExploreSearchFilters filters, String query) {
  final categories = filters.effectiveCategories;
  final only = categories.length == 1 ? categories.single : null;
  final rating = only == 'accommodation' && filters.sort == ExplorePlaceSort.rating;
  return PlaceSearchQuery(
    category: only,
    subcategory: filters.subcategory,
    country: filters.countryCode,
    destinationSlug: filters.destinationSlug,
    q: query.isEmpty ? null : query,
    featured: filters.helmsPicks ? true : null,
    minRating: only == 'accommodation' ? filters.minRating : null,
    sort: rating ? 'rating' : 'name',
  );
}

bool _branchConflicts(PlaceSearchQuery base, {String? category, String? subcategory, String? tag}) {
  if (base.category != null && category != null && base.category != category) {
    return true;
  }
  if (base.subcategory != null &&
      subcategory != null &&
      base.subcategory != subcategory) {
    return true;
  }
  if (base.tag != null && tag != null && base.tag != tag) return true;
  return false;
}

PlaceSearchQuery _branch(
  PlaceSearchQuery base, {
  String? category,
  String? subcategory,
  String? tag,
}) {
  return base.copyWith(
    category: category ?? base.category,
    subcategory: subcategory ?? base.subcategory,
    tag: tag ?? base.tag,
  );
}

/// OR within selected interests, AND with the other active filters.
///
/// Multiple selected tags are an intersection of separate single-tag queries
/// because the public API accepts one `tag`. A looking-for group with more
/// than one category is the same union, fully paged by the loader.
PlaceFetchPlan buildPlaceFetchPlan(ExploreSearchFilters filters, String query) {
  if (!placesAcceptFilters(filters)) return const PlaceFetchPlan.skipped();
  final categories = filters.effectiveCategories.toList()..sort();
  final PlaceFetchPlan structural;
  if (categories.length <= 1) {
    structural = _planForSingleCategory(filters, query);
  } else {
    final pieces = [
      for (final category in categories)
        _planForSingleCategory(
          filters.copyWith(category: category, lookingFor: null),
          query,
        ),
    ];
    structural = _mergeCategoryPlans(pieces);
  }
  if (!structural.applicable || structural.isEmptyMatch) return structural;
  return _appendPreferences(structural, filters, query);
}

PlaceFetchPlan _mergeCategoryPlans(List<PlaceFetchPlan> plans) {
  if (plans.any((plan) => !plan.applicable)) return const PlaceFetchPlan.skipped();
  if (plans.isEmpty || plans.every((plan) => plan.isEmptyMatch)) {
    return const PlaceFetchPlan(mode: PlaceFetchMode.union, queries: []);
  }
  if (plans.every((plan) => plan.mode == PlaceFetchMode.intersect)) {
    final mains = <PlaceSearchQuery>[];
    final byTag = <String, List<PlaceSearchQuery>>{};
    for (final plan in plans) {
      if (plan.queries.isEmpty) continue;
      mains.add(plan.queries.first.copyWith(tag: null));
      for (final placeQuery in plan.queries) {
        final tag = placeQuery.tag;
        if (tag == null) continue;
        byTag.putIfAbsent(tag, () => []).add(placeQuery);
      }
    }
    return PlaceFetchPlan(
      mode: PlaceFetchMode.union,
      queries: mains,
      andUnions: byTag.values.toList(),
    );
  }
  final byTag = <String, List<PlaceSearchQuery>>{};
  for (final plan in plans) {
    for (final placeQuery in plan.intersect) {
      final tag = placeQuery.tag;
      if (tag == null) continue;
      byTag.putIfAbsent(tag, () => []).add(placeQuery);
    }
  }
  return PlaceFetchPlan(
    mode: PlaceFetchMode.union,
    queries: [for (final plan in plans) ...plan.queries],
    andUnions: byTag.values.toList(),
  );
}

PlaceFetchPlan _appendPreferences(
  PlaceFetchPlan plan,
  ExploreSearchFilters filters,
  String query,
) {
  if (filters.preferences.isEmpty) return plan;
  final base = _basePlaceQuery(filters, query).copyWith(category: null);
  final unions = <List<PlaceSearchQuery>>[...plan.andUnions];
  for (final id in filters.preferences.toList()..sort()) {
    final preference = explorePreferenceById[id];
    if (preference == null) {
      return const PlaceFetchPlan(mode: PlaceFetchMode.union, queries: []);
    }
    final branches = <PlaceSearchQuery>[];
    for (final tag in preference.placeTags.toList()..sort()) {
      branches.add(base.copyWith(tag: tag));
    }
    for (final subcategory in preference.placeSubcategories.toList()..sort()) {
      if (base.subcategory != null && base.subcategory != subcategory) continue;
      branches.add(base.copyWith(subcategory: subcategory, tag: null));
    }
    if (branches.isEmpty) {
      return const PlaceFetchPlan(mode: PlaceFetchMode.union, queries: []);
    }
    unions.add(branches);
  }
  return PlaceFetchPlan(
    mode: plan.mode,
    queries: plan.queries,
    intersect: plan.intersect,
    andUnions: unions,
    applicable: plan.applicable,
  );
}

PlaceFetchPlan _planForSingleCategory(ExploreSearchFilters filters, String query) {
  final base = _basePlaceQuery(filters, query);
  final tags = filters.tags.toList()..sort();

  if (filters.interests.isEmpty && tags.length <= 1) {
    return PlaceFetchPlan(
      mode: PlaceFetchMode.single,
      queries: [_branch(base, tag: tags.isEmpty ? null : tags.single)],
    );
  }

  if (filters.interests.isEmpty) {
    return PlaceFetchPlan(
      mode: PlaceFetchMode.intersect,
      queries: [for (final tag in tags) _branch(base, tag: tag)],
    );
  }

  final branches = <PlaceSearchQuery>[];
  final seen = <String>{};
  for (final interest in filters.interests) {
    final evidence = exploreInterestEvidence(interest);
    void add({String? category, String? subcategory, String? tag}) {
      if (_branchConflicts(base, category: category, subcategory: subcategory, tag: tag)) {
        return;
      }
      if (tags.length == 1 && tag != null && tag != tags.single) return;
      final forcedTag = tags.length == 1 ? tags.single : tag;
      final queryBranch = _branch(
        base,
        category: category,
        subcategory: subcategory,
        tag: forcedTag,
      );
      final key = [
        queryBranch.category ?? '',
        queryBranch.subcategory ?? '',
        queryBranch.tag ?? '',
      ].join('|');
      if (seen.add(key)) branches.add(queryBranch);
    }

    for (final category in evidence.placeCategories) {
      add(category: category);
    }
    for (final subcategory in evidence.placeSubcategories) {
      add(subcategory: subcategory);
    }
    for (final tag in evidence.placeTags) {
      add(tag: tag);
    }
  }

  if (tags.length > 1) {
    if (branches.isEmpty) {
      return const PlaceFetchPlan(mode: PlaceFetchMode.union, queries: []);
    }
    return PlaceFetchPlan(
      mode: PlaceFetchMode.union,
      queries: branches,
      intersect: [for (final tag in tags) _branch(base, tag: tag)],
    );
  }

  return PlaceFetchPlan(mode: PlaceFetchMode.union, queries: branches);
}

/// True when destination interests or tags must be applied after a full read.
bool destinationsNeedFullRead(ExploreSearchFilters filters) {
  return filters.interests.isNotEmpty ||
      filters.tags.isNotEmpty ||
      filters.preferences.isNotEmpty ||
      filters.destinationSlug != null;
}

Set<String> _normalizedTags(Iterable<String> tags) => {
      for (final tag in tags) tag.trim().toLowerCase(),
    };

bool destinationPassesFilters(
  DestinationListItem item,
  ExploreSearchFilters filters,
) {
  if (!destinationsAcceptFilters(filters)) return false;
  final country = filters.countryCode?.trim().toUpperCase();
  if (country != null && country.isNotEmpty) {
    if (item.countryCode?.trim().toUpperCase() != country) return false;
  }
  if (filters.helmsPicks && !item.isFeatured) return false;
  if (filters.destinationSlug != null &&
      item.slug.trim().toLowerCase() !=
          filters.destinationSlug!.trim().toLowerCase()) {
    return false;
  }
  final tags = _normalizedTags(item.tags);
  for (final tag in filters.tags) {
    if (!tags.contains(tag.trim().toLowerCase())) return false;
  }
  for (final id in filters.preferences) {
    final preference = explorePreferenceById[id];
    if (preference == null || tags.intersection(preference.destinationTags).isEmpty) {
      return false;
    }
  }
  if (filters.interests.isNotEmpty) {
    final wanted = <String>{};
    for (final interest in filters.interests) {
      wanted.addAll(exploreInterestEvidence(interest).destinationTags);
    }
    if (tags.intersection(wanted).isEmpty) return false;
  }
  return true;
}

/// Mirrors destination `q`: case-insensitive substring of name or slug.
bool destinationTextMatches(DestinationListItem item, String query) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return true;
  if (item.nameEn.toLowerCase().contains(q)) return true;
  final ar = item.nameAr?.toLowerCase();
  if (ar != null && ar.contains(q)) return true;
  return item.slug.toLowerCase().contains(q);
}

class ExplorePackageHit {
  const ExplorePackageHit({
    required this.id,
    required this.slug,
    required this.title,
    required this.destinationSlug,
    this.titleAr,
    this.summary,
    this.durationDays,
    this.coverUrl,
    this.coverAlt,
    this.snapshot,
  });

  final String id;
  final String slug;
  final String title;
  final String? titleAr;
  final String? summary;
  final int? durationDays;
  final String destinationSlug;
  final String? coverUrl;
  final String? coverAlt;
  final TripPreviewDraftSnapshot? snapshot;

  static ExplorePackageHit? tryParse(Map<String, dynamic> json) {
    final title = _text(json['titleEn']);
    final slug = _text(json['slug']);
    final destinationSlug = _text(json['destinationSlug']);
    if (title == null || slug == null || destinationSlug == null) return null;
    final id = _text(json['id']) ?? slug;
    final content = json['content'];
    final snapshot = content is Map
        ? tryParseTripPreviewDraft(Map<String, dynamic>.from(content))
        : null;
    String? coverUrl;
    String? coverAlt;
    final cover = json['cover'];
    if (cover is Map) {
      final map = Map<String, dynamic>.from(cover);
      final url = _text(map['url']);
      final alt = usableCoverAlt(_text(map['altTextEn']));
      if (url != null && alt != null) {
        coverUrl = url;
        coverAlt = alt;
      }
    }
    final duration = json['durationDays'];
    return ExplorePackageHit(
      id: id,
      slug: slug,
      title: title,
      titleAr: _text(json['titleAr']),
      summary: _text(json['summaryEn']) ?? _text(json['summaryAr']),
      durationDays: duration is num ? duration.toInt() : null,
      destinationSlug: destinationSlug,
      coverUrl: coverUrl,
      coverAlt: coverAlt,
      snapshot: snapshot,
    );
  }
}

String? _text(Object? raw) {
  if (raw is! String) return null;
  final trimmed = raw.trim();
  return trimmed.isEmpty ? null : trimmed;
}

bool packagePassesFilters({
  required ExplorePackageHit package,
  required ExploreSearchFilters filters,
  required String query,
  required Map<String, DestinationListItem> destinationsBySlug,
}) {
  if (!packagesAcceptFilters(filters)) return false;
  final q = query.trim().toLowerCase();
  if (q.isNotEmpty) {
    final haystack = [
      package.title,
      package.titleAr,
      package.summary,
      package.slug,
      package.destinationSlug,
    ].whereType<String>().join('\n').toLowerCase();
    if (!haystack.contains(q)) return false;
  }
  if (filters.destinationSlug != null &&
      package.destinationSlug.trim().toLowerCase() !=
          filters.destinationSlug!.trim().toLowerCase()) {
    return false;
  }
  final needsDestination =
      filters.countryCode != null || filters.interests.isNotEmpty;
  if (!needsDestination) return true;
  final destination = destinationsBySlug[package.destinationSlug.trim().toLowerCase()];
  if (destination == null) return false;
  if (filters.countryCode != null &&
      destination.countryCode?.trim().toUpperCase() !=
          filters.countryCode!.trim().toUpperCase()) {
    return false;
  }
  if (filters.interests.isEmpty) return true;
  final tags = _normalizedTags(destination.tags);
  final wanted = <String>{};
  for (final interest in filters.interests) {
    wanted.addAll(exploreInterestEvidence(interest).destinationTags);
  }
  return tags.intersection(wanted).isNotEmpty;
}

/// A published accommodation rating with a finite value inside its scale and
/// a non-empty source. Other categories never unlock rating controls.
bool isValidAccommodationRating(PlaceListItem place) {
  if (place.category.trim().toLowerCase() != 'accommodation') return false;
  final value = place.ratingValue;
  final scale = place.ratingScale;
  final source = place.ratingSource?.trim();
  if (value == null || scale == null || source == null || source.isEmpty) {
    return false;
  }
  if (!value.isFinite || !scale.isFinite || scale <= 0) return false;
  if (value < 0 || value > scale) return false;
  return true;
}

class AccommodationRatingFacet {
  const AccommodationRatingFacet({
    required this.available,
    this.scale,
    this.thresholds = const [],
  });

  final bool available;
  final int? scale;
  final List<int> thresholds;
}

AccommodationRatingFacet accommodationRatingFacet(Iterable<PlaceListItem> places) {
  final valid = [for (final place in places) if (isValidAccommodationRating(place)) place];
  if (valid.isEmpty) return const AccommodationRatingFacet(available: false);
  final scales = valid.map((place) => place.ratingScale!.round()).toSet();
  if (scales.length != 1) return const AccommodationRatingFacet(available: false);
  final scale = scales.single;
  if (scale < 1) return const AccommodationRatingFacet(available: false);
  final thresholds = <int>[
    for (var step = 1; step <= scale; step++)
      if (valid.any((place) => place.ratingValue! >= step)) step,
  ];
  if (thresholds.isEmpty) return const AccommodationRatingFacet(available: false);
  return AccommodationRatingFacet(
    available: true,
    scale: scale,
    thresholds: thresholds,
  );
}

List<DestinationListItem> dedupeDestinations(Iterable<DestinationListItem> items) {
  final seen = <String>{};
  final unique = <DestinationListItem>[];
  for (final item in items) {
    if (seen.add(item.id)) unique.add(item);
  }
  return unique;
}

List<PlaceListItem> mergePlaces(
  Iterable<PlaceListItem> places, {
  required bool byRating,
}) {
  final byId = <String, PlaceListItem>{};
  for (final place in places) {
    byId.putIfAbsent(place.id, () => place);
  }
  final merged = byId.values.toList(growable: true);
  merged.sort((a, b) {
    if (byRating) {
      final left = a.ratingValue;
      final right = b.ratingValue;
      if (left == null && right != null) return 1;
      if (left != null && right == null) return -1;
      if (left != null && right != null && left != right) {
        return right.compareTo(left);
      }
    }
    final name = a.nameEn.toLowerCase().compareTo(b.nameEn.toLowerCase());
    if (name != 0) return name;
    return a.slug.compareTo(b.slug);
  });
  return merged;
}

List<PlaceListItem> intersectPlaces(List<List<PlaceListItem>> groups) {
  if (groups.isEmpty) return const [];
  var ids = groups.first.map((place) => place.id).toSet();
  for (final group in groups.skip(1)) {
    ids = ids.intersection(group.map((place) => place.id).toSet());
  }
  final first = {for (final place in groups.first) place.id: place};
  return [
    for (final id in ids)
      if (first[id] != null) first[id]!,
  ];
}

List<T> slicePage<T>(List<T> items, {required int offset, required int limit}) {
  if (offset >= items.length || limit <= 0) return const [];
  final end = offset + limit;
  return items.sublist(offset, end > items.length ? items.length : end);
}

const explorePlaceCategoryOrder = <String>[
  'accommodation',
  'restaurant',
  'cafe',
  'bar',
  'beach_club',
  'attraction',
  'activity',
  'nightlife',
  'transport',
];

const explorePlaceCategoryLabels = <String, String>{
  'accommodation': 'Accommodation',
  'restaurant': 'Restaurant',
  'cafe': 'Cafe',
  'bar': 'Bar',
  'beach_club': 'Beach club',
  'attraction': 'Attraction',
  'activity': 'Activity',
  'nightlife': 'Nightlife',
  'transport': 'Transportation',
};

String exploreCategoryLabel(String category) =>
    explorePlaceCategoryLabels[category] ?? exploreSlugLabel(category);

String exploreSlugLabel(String slug) {
  final cleaned = slug.replaceAll('_', ' ').trim();
  if (cleaned.isEmpty) return slug;
  return cleaned[0].toUpperCase() + cleaned.substring(1);
}

String exploreWordsLabel(String slug) {
  final words = slug.split('_').where((word) => word.isNotEmpty).toList();
  if (words.isEmpty) return slug;
  return words
      .map((word) => word[0].toUpperCase() + word.substring(1))
      .join(' ');
}

class ExploreSearchFacets {
  const ExploreSearchFacets({
    required this.destinations,
    required this.categories,
    required this.subcategoriesByCategory,
    required this.tags,
    required this.tagLabels,
    required this.helmsPicksAvailable,
    required this.ratings,
    this.preferenceCountryCodes = const {},
    this.preferenceDestinationSlugs = const {},
  });

  final List<DestinationListItem> destinations;
  final List<String> categories;
  final Map<String, List<String>> subcategoriesByCategory;
  final List<String> tags;
  final Map<String, String> tagLabels;
  final bool helmsPicksAvailable;
  final AccommodationRatingFacet ratings;
  final Map<String, Set<String>> preferenceCountryCodes;
  final Map<String, Set<String>> preferenceDestinationSlugs;

  List<DestinationListItem> destinationsIn(String? countryCode) {
    if (countryCode == null || countryCode.trim().isEmpty) return destinations;
    final code = countryCode.trim().toUpperCase();
    return [
      for (final destination in destinations)
        if (destination.countryCode?.trim().toUpperCase() == code) destination,
    ];
  }
}

ExploreSearchFacets buildExploreSearchFacets({
  required List<DestinationListItem> destinations,
  required List<PlaceListItem> places,
  Map<String, String> tagLabels = const {},
}) {
  final categoriesPresent = places.map((place) => place.category).toSet();
  final categories = [
    for (final category in explorePlaceCategoryOrder)
      if (categoriesPresent.contains(category)) category,
  ];
  final subcategories = <String, Set<String>>{};
  var featuredPlace = false;
  for (final place in places) {
    if (place.isFeatured) featuredPlace = true;
    final subcategory = place.subcategory?.trim();
    if (subcategory == null || subcategory.isEmpty) continue;
    subcategories.putIfAbsent(place.category, () => {}).add(subcategory);
  }
  final tags = <String>{};
  for (final destination in destinations) {
    for (final tag in destination.tags) {
      final slug = tag.trim().toLowerCase();
      if (slug.isNotEmpty) tags.add(slug);
    }
  }
  final tagList = tags.toList()
    ..sort((a, b) {
      final left = (tagLabels[a] ?? exploreSlugLabel(a)).toLowerCase();
      final right = (tagLabels[b] ?? exploreSlugLabel(b)).toLowerCase();
      return left.compareTo(right);
    });
  final destinationsBySlug = <String, DestinationListItem>{
    for (final destination in destinations) destination.slug.trim().toLowerCase(): destination,
  };
  final preferenceCountries = <String, Set<String>>{};
  final preferenceDestinations = <String, Set<String>>{};
  for (final preference in explorePreferences) {
    final countries = <String>{};
    final slugs = <String>{};
    for (final destination in destinations) {
      final tags = _normalizedTags(destination.tags);
      if (tags.intersection(preference.destinationTags).isEmpty) continue;
      slugs.add(destination.slug);
      final code = destination.countryCode?.trim().toUpperCase();
      if (code != null && code.isNotEmpty) countries.add(code);
    }
    for (final place in places) {
      final subcategory = place.subcategory?.trim().toLowerCase();
      if (subcategory == null || !preference.placeSubcategories.contains(subcategory)) {
        continue;
      }
      final slug = place.destinationSlug?.trim().toLowerCase();
      if (slug != null && slug.isNotEmpty) slugs.add(slug);
      final code = place.countryCode?.trim().toUpperCase() ??
          destinationsBySlug[slug]?.countryCode?.trim().toUpperCase();
      if (code != null && code.isNotEmpty) countries.add(code);
    }
    preferenceCountries[preference.id] = countries;
    preferenceDestinations[preference.id] = slugs;
  }
  return ExploreSearchFacets(
    destinations: destinations,
    categories: categories,
    subcategoriesByCategory: {
      for (final entry in subcategories.entries)
        entry.key: (entry.value.toList()..sort()),
    },
    tags: tagList,
    tagLabels: tagLabels,
    helmsPicksAvailable:
        featuredPlace || destinations.any((destination) => destination.isFeatured),
    ratings: accommodationRatingFacet(places),
    preferenceCountryCodes: preferenceCountries,
    preferenceDestinationSlugs: preferenceDestinations,
  );
}

List<String> exploreSubcategoriesFor(
  Set<String> categories,
  ExploreSearchFacets facets,
) {
  final values = <String>{
    for (final category in categories) ...facets.subcategoriesByCategory[category] ?? const <String>[],
  };
  final sorted = values.toList()
    ..sort((a, b) => exploreWordsLabel(a).compareTo(exploreWordsLabel(b)));
  return sorted;
}

List<ExplorePreference> visibleExplorePreferences({
  required ExploreSearchFacets facets,
  required ExploreLookingFor? lookingFor,
  required String? countryCode,
  required String? destinationSlug,
}) {
  return [
    for (final preference in explorePreferences)
      if (_preferenceVisible(
        preference,
        facets: facets,
        lookingFor: lookingFor,
        countryCode: countryCode,
        destinationSlug: destinationSlug,
      ))
        preference,
  ];
}

bool _preferenceVisible(
  ExplorePreference preference, {
  required ExploreSearchFacets facets,
  required ExploreLookingFor? lookingFor,
  required String? countryCode,
  required String? destinationSlug,
}) {
  if (lookingFor != null && !preference.groups.contains(lookingFor)) return false;
  final countries = facets.preferenceCountryCodes[preference.id] ?? const {};
  final slugs = facets.preferenceDestinationSlugs[preference.id] ?? const {};
  if (countries.isEmpty && slugs.isEmpty) return false;
  final destination = destinationSlug?.trim().toLowerCase();
  if (destination != null && destination.isNotEmpty) return slugs.contains(destination);
  final country = countryCode?.trim().toUpperCase();
  if (country != null && country.isNotEmpty) return countries.contains(country);
  return true;
}

/// Drops selections that the current sheet can no longer show.
ExploreSearchFilters coerceExploreFilters(
  ExploreSearchFilters draft,
  ExploreSearchFacets facets,
) {
  final countryCodes = <String>{
    for (final destination in facets.destinations)
      if (destination.countryCode?.trim().isNotEmpty ?? false)
        destination.countryCode!.trim().toUpperCase(),
  };
  final country = draft.countryCode == null || countryCodes.contains(draft.countryCode!.trim().toUpperCase())
      ? draft.countryCode?.trim().toUpperCase()
      : null;
  final destinationOk = country != null &&
      draft.destinationSlug != null &&
      facets.destinationsIn(country).any(
        (destination) => destination.slug == draft.destinationSlug,
      );
  var lookingFor = draft.lookingFor;
  final knownCategories = facets.categories.toSet();
  if (lookingFor != null &&
      !exploreLookingForCategories[lookingFor]!.any(knownCategories.contains)) {
    lookingFor = null;
  }
  final singleCategory = lookingFor == null ? draft.category?.trim() : null;
  final resolvedCategory =
      singleCategory != null && knownCategories.contains(singleCategory) ? singleCategory : null;
  final resolvedLookingFor = lookingFor;
  final resolvedCategories = ExploreSearchFilters(
    lookingFor: resolvedLookingFor,
    category: resolvedCategory,
  ).effectiveCategories;
  final subcategories = exploreSubcategoriesFor(resolvedCategories, facets);
  final subcategory = subcategories.contains(draft.subcategory) ? draft.subcategory : null;
  final visible = visibleExplorePreferences(
    facets: facets,
    lookingFor: resolvedLookingFor,
    countryCode: country,
    destinationSlug: destinationOk ? draft.destinationSlug : null,
  ).map((preference) => preference.id).toSet();
  final ratingOk = resolvedCategories.length == 1 &&
      resolvedCategories.single == 'accommodation' &&
      facets.ratings.available &&
      (draft.minRating == null || facets.ratings.thresholds.contains(draft.minRating!.round()));
  return ExploreSearchFilters(
    interests: draft.interests,
    lookingFor: resolvedLookingFor,
    category: resolvedCategory,
    countryCode: country,
    destinationSlug: destinationOk ? draft.destinationSlug : null,
    subcategory: subcategory,
    tags: draft.tags.where(facets.tags.contains).toSet(),
    preferences: draft.preferences.where(visible.contains).toSet(),
    helmsPicks: draft.helmsPicks && facets.helmsPicksAvailable,
    minRating: ratingOk ? draft.minRating : null,
    sort: ratingOk ? draft.sort : ExplorePlaceSort.name,
  );
}
