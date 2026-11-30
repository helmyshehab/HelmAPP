import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/discover/destination_list_item.dart';
import 'package:helm_mobile/discover/explore_interest_match.dart';
import 'package:helm_mobile/discover/place_list_item.dart';

DestinationListItem _dest({
  required String slug,
  required String name,
  List<String> tags = const [],
}) {
  return DestinationListItem(
    id: slug,
    slug: slug,
    nameEn: name,
    tags: tags,
  );
}

PlaceListItem _place({
  required String slug,
  required String name,
  required String category,
  String? description,
}) {
  return PlaceListItem(
    id: slug,
    slug: slug,
    nameEn: name,
    category: category,
    shortDescriptionEn: description,
  );
}

void main() {
  test('matches destinations by tags and published nightlife venues', () {
    final ubud = _dest(
      slug: 'ubud',
      name: 'Ubud',
      tags: const ['culture', 'nature'],
    );
    final matches = buildInterestMatches(
      interest: TripInterest.nightlife,
      destinations: [ubud],
      placesByDestinationSlug: {
        'ubud': [
          _place(
            slug: 'ubud-donna',
            name: 'Donna',
            category: 'bar',
            description: 'Cocktail bar in central Ubud.',
          ),
        ],
      },
    );

    expect(matches, hasLength(1));
    expect(matches.first.exampleActivity, contains('Donna'));
    expect(matches.first.whyMatch, contains('Nightlife'));
  });

  test('sparse when no tags and no matching places', () {
    final matches = buildInterestMatches(
      interest: TripInterest.food,
      destinations: [
        _dest(slug: 'tbilisi', name: 'Tbilisi', tags: const ['culture']),
      ],
      placesByDestinationSlug: {
        'tbilisi': [
          _place(
            slug: 'tbilisi-museum',
            name: 'Museum',
            category: 'attraction',
          ),
        ],
      },
    );

    expect(matches, isEmpty);
  });

  test('Explore chip set excludes Adventure', () {
    expect(
      exploreTripInterests,
      [
        TripInterest.culture,
        TripInterest.nature,
        TripInterest.food,
        TripInterest.nightlife,
      ],
    );
  });
}
