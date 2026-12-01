import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/discover/destination_list_item.dart';
import 'package:helm_mobile/discover/explore_search.dart';
import 'package:helm_mobile/discover/place_list_item.dart';

DestinationListItem destination({
  required String slug,
  List<String> tags = const [],
  String country = 'ID',
  bool featured = false,
}) {
  return DestinationListItem(
    id: slug,
    slug: slug,
    nameEn: slug,
    countryCode: country,
    isFeatured: featured,
    tags: tags,
  );
}

PlaceListItem place({
  required String id,
  required String name,
  required String category,
  String? subcategory,
  double? rating,
  double? scale,
  String? source,
}) {
  return PlaceListItem(
    id: id,
    slug: id,
    nameEn: name,
    category: category,
    subcategory: subcategory,
    ratingValue: rating,
    ratingScale: scale,
    ratingSource: source,
  );
}

void main() {
  test('interests are OR and other filters AND', () {
    final plan = buildPlaceFetchPlan(
      const ExploreSearchFilters(
        interests: {TripInterest.food, TripInterest.adventure},
        countryCode: 'ID',
        category: 'activity',
      ),
      '',
    );

    expect(plan.mode, PlaceFetchMode.union);
    expect(plan.queries, isNotEmpty);
    expect(
      plan.queries.every((query) => query.country == 'ID'),
      isTrue,
    );
    expect(
      plan.queries.every((query) => query.category == null || query.category == 'activity'),
      isTrue,
    );
    expect(
      plan.queries.any((query) => query.category == 'restaurant'),
      isFalse,
    );
    expect(
      plan.queries.any((query) => query.subcategory == 'kayak'),
      isTrue,
    );
    expect(
      plan.queries.any((query) => query.subcategory == 'cooking_class'),
      isTrue,
    );
  });

  test('tag filters AND with the selected category', () {
    final plan = buildPlaceFetchPlan(
      const ExploreSearchFilters(
        interests: {TripInterest.nightlife},
        category: 'restaurant',
        tags: {'temple', 'heritage'},
      ),
      'ubud',
    );

    expect(plan.applicable, isTrue);
    expect(plan.queries.every((query) => query.category == 'restaurant'), isTrue);
    expect(plan.queries.any((query) => query.category == 'nightlife'), isFalse);
    expect(plan.intersect.map((query) => query.tag).toList(), ['heritage', 'temple']);
  });

  test('rating filters do not apply outside accommodation', () {
    expect(
      placesAcceptFilters(
        const ExploreSearchFilters(
          category: 'restaurant',
          minRating: 4,
        ),
      ),
      isFalse,
    );
    expect(
      destinationsAcceptFilters(
        const ExploreSearchFilters(category: 'accommodation', sort: ExplorePlaceSort.rating),
      ),
      isFalse,
    );
    expect(
      packagesAcceptFilters(const ExploreSearchFilters(helmsPicks: true)),
      isFalse,
    );
    expect(
      packagesAcceptFilters(
        const ExploreSearchFilters(interests: {TripInterest.culture}),
      ),
      isTrue,
    );
  });

  test('destination interest match uses the full tag set, not one page', () {
    final filters = const ExploreSearchFilters(
      interests: {TripInterest.adventure, TripInterest.food},
    );
    final catalog = [
      destination(slug: 'ubud', tags: ['adventure', 'culture']),
      destination(slug: 'pattaya', tags: ['nightlife']),
      destination(slug: 'bangkok', tags: ['food']),
    ];

    final matched = [
      for (final item in catalog)
        if (destinationPassesFilters(item, filters)) item.slug,
    ];
    expect(matched, ['ubud', 'bangkok']);
  });

  test('merged places dedupe and sort the complete union', () {
    final merged = mergePlaces(
      [
        place(id: 'b', name: 'Beta', category: 'cafe'),
        place(id: 'a', name: 'Alpha', category: 'restaurant'),
        place(id: 'b', name: 'Beta duplicate', category: 'cafe'),
        place(id: 'c', name: 'Alpha', category: 'cafe'),
      ],
      byRating: false,
    );

    expect(merged.map((item) => item.id).toList(), ['a', 'c', 'b']);
    expect(slicePage(merged, offset: 1, limit: 1).single.id, 'c');
  });

  test('highest-rated sort is limited to valid accommodation ratings', () {
    final facet = accommodationRatingFacet([
      place(
        id: 'hotel',
        name: 'Hotel',
        category: 'accommodation',
        rating: 4.5,
        scale: 5,
        source: 'Tripadvisor',
      ),
      place(
        id: 'bar',
        name: 'Bar',
        category: 'bar',
        rating: 4.9,
        scale: 5,
        source: 'Tripadvisor',
      ),
      place(
        id: 'bare',
        name: 'Bare',
        category: 'accommodation',
        rating: 4,
      ),
    ]);

    expect(facet.available, isTrue);
    expect(facet.scale, 5);
    expect(facet.thresholds, [1, 2, 3, 4]);

    final none = accommodationRatingFacet([
      place(
        id: 'bar',
        name: 'Bar',
        category: 'bar',
        rating: 4.9,
        scale: 5,
        source: 'Tripadvisor',
      ),
    ]);
    expect(none.available, isFalse);
  });

  test('dining searches every category in the group', () {
    final plan = buildPlaceFetchPlan(
      const ExploreSearchFilters(lookingFor: ExploreLookingFor.dining),
      'ubud',
    );

    expect(plan.mode, PlaceFetchMode.union);
    expect(
      plan.queries.map((query) => query.category).toList(),
      ['cafe', 'restaurant'],
    );
    expect(plan.queries.every((query) => query.q == 'ubud'), isTrue);
  });

  test('temple aliases are one preference and preferences AND together', () {
    final plan = buildPlaceFetchPlan(
      const ExploreSearchFilters(preferences: {'temples', 'beach'}),
      '',
    );

    expect(plan.andUnions, hasLength(2));
    final templeTags = plan.andUnions
        .expand((union) => union)
        .map((query) => query.tag)
        .whereType<String>()
        .toSet();
    expect(templeTags, containsAll(['temple', 'temples', 'beach']));
    expect(exploreGeographicTags, contains('railay'));
    expect(explorePreferenceById.containsKey('railay'), isFalse);
  });

  test('stays hide activity preferences and a missing country clears destination', () {
    final facets = buildExploreSearchFacets(
      destinations: [
        destination(slug: 'ubud', country: 'ID', tags: ['jungle', 'villas']),
        destination(slug: 'phuket', country: 'TH', tags: ['diving', 'beach']),
      ],
      places: [
        place(id: 'villa', name: 'Villa', category: 'accommodation', subcategory: 'villa'),
        place(id: 'dive', name: 'Dive', category: 'activity', subcategory: 'diving'),
      ],
    );
    final coerced = coerceExploreFilters(
      const ExploreSearchFilters(
        lookingFor: ExploreLookingFor.stays,
        countryCode: 'TH',
        destinationSlug: 'ubud',
        preferences: {'diving', 'villas'},
      ),
      facets,
    );

    expect(coerced.destinationSlug, isNull);
    expect(coerced.preferences, isEmpty);
    final visible = visibleExplorePreferences(
      facets: facets,
      lookingFor: ExploreLookingFor.stays,
      countryCode: 'TH',
      destinationSlug: null,
    ).map((preference) => preference.id);
    expect(visible, contains('beach'));
    expect(visible, isNot(contains('diving')));
    expect(visible, isNot(contains('villas')));
  });

  test('packages follow destination interests and skip incompatible filters', () {
    final ubud = destination(slug: 'ubud', tags: ['culture', 'adventure']);
    final istanbul = destination(slug: 'istanbul', country: 'TR');
    final directory = {'ubud': ubud, 'istanbul': istanbul};
    final culture = ExplorePackageHit(
      id: 'ubud-culture',
      slug: 'ubud-culture',
      title: 'Ubud culture escape',
      destinationSlug: 'ubud',
    );
    final bosphorus = ExplorePackageHit(
      id: 'bosphorus',
      slug: 'bosphorus',
      title: 'Istanbul Bosphorus escape',
      destinationSlug: 'istanbul',
    );

    expect(
      packagePassesFilters(
        package: culture,
        filters: const ExploreSearchFilters(interests: {TripInterest.culture}),
        query: '',
        destinationsBySlug: directory,
      ),
      isTrue,
    );
    expect(
      packagePassesFilters(
        package: bosphorus,
        filters: const ExploreSearchFilters(interests: {TripInterest.culture}),
        query: '',
        destinationsBySlug: directory,
      ),
      isFalse,
    );
    expect(
      packagePassesFilters(
        package: culture,
        filters: const ExploreSearchFilters(category: 'cafe'),
        query: '',
        destinationsBySlug: directory,
      ),
      isFalse,
    );
  });
}
