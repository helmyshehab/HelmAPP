import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/money_takes_you/money_budget.dart';
import 'package:helm_mobile/build/money_takes_you/money_takes_you_option.dart';
import 'package:helm_mobile/build/money_takes_you/money_takes_you_planner.dart';
import 'package:helm_mobile/build/money_takes_you/surprise_recommendation_presentation.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/discover/destination_list_item.dart';

TripAnswers _answers() => syncGroupBudgetFromEntry(
      const TripAnswers(
        budgetEnteredEgp: 120000,
        budgetEntryMode: MoneyBudgetEntryMode.groupTotal,
        adultCount: 2,
        travelerCount: 2,
        nights: 6,
        budgetKind: TripBudgetKind.target,
        budgetCategories: {
          TripBudgetCategory.flights,
          TripBudgetCategory.stays,
          TripBudgetCategory.activities,
        },
        interests: {TripInterest.culture},
        pace: TripPace.balanced,
        departureCity: 'Cairo, Egypt',
        departureCityId: 'c3333333-3333-3333-3333-333333333333',
        dateMode: TripDateMode.nightsOnly,
      ),
    );

DestinationListItem _dest({
  required String slug,
  required String nameEn,
  required String id,
  String? summaryEn,
  double? latitude,
  double? longitude,
  String? coverImageUrl,
}) {
  return DestinationListItem.fromJson({
    'id': id,
    'slug': slug,
    'nameEn': nameEn,
    'summaryEn': summaryEn,
    'countryCode': 'ID',
    if (latitude != null) 'latitude': latitude,
    if (longitude != null) 'longitude': longitude,
    if (coverImageUrl != null) 'cover': {'url': coverImageUrl},
    'status': 'published',
  });
}

void main() {
  final options = generateMoneyTakesYouOptions(
    syncGroupBudgetFromEntry(
      _answers().copyWith(budgetEnteredEgp: 250000),
    ),
    publishedSlugs: {
      'ubud-village-hotel',
      'uluwatu-alila-villas',
      'ubud-sacred-monkey-forest',
    },
  ).options;

  test('joins destination and overnight area slugs without inventing lodging pins',
      () {
    expect(options.length, greaterThanOrEqualTo(2));
    final split = options.firstWhere(
      (o) => o.id == MoneyTakesYouCandidateId.ubudUluwatuSplit,
    );
    final slugs = destinationSlugsForMoneyTakesYouOption(split);
    expect(slugs, containsAll(<String>['ubud', 'uluwatu']));
    expect(
      slugs.any((s) => s.contains('alila') || s.contains('hotel')),
      isFalse,
    );
  });

  test('adapts genuine planner options with catalog covers and coordinates', () {
    final catalog = {
      'ubud': _dest(
        id: '11111111-1111-1111-1111-111111111111',
        slug: 'ubud',
        nameEn: 'Ubud',
        summaryEn: 'Cultural heart of Bali',
        latitude: -8.5069,
        longitude: 115.2625,
        coverImageUrl: 'https://cdn.test/ubud.jpg',
      ),
      'uluwatu': _dest(
        id: '22222222-2222-2222-2222-222222222222',
        slug: 'uluwatu',
        nameEn: 'Uluwatu',
        summaryEn: 'Cliffside south Bali',
        latitude: -8.8291,
        longitude: 115.0849,
      ),
    };

    final presentations = adaptSurpriseRecommendations(
      options: options,
      destinationsBySlug: catalog,
    );

    expect(presentations.length, options.length);
    expect(presentations.length, lessThanOrEqualTo(3));

    final split = presentations.firstWhere(
      (p) => p.optionId == MoneyTakesYouCandidateId.ubudUluwatuSplit.name,
    );
    expect(split.markerSlugs, containsAll(<String>['ubud', 'uluwatu']));
    expect(split.focusSlug, 'ubud');
    expect(split.coverUrl, 'https://cdn.test/ubud.jpg');
    expect(split.summary, 'Cultural heart of Bali');
    expect(split.displayTotalEgp, split.option.displayTotalEgp);
    expect(split.nights, 6);
    expect(split.durationLabel, '6 nights · 2 travelers');
    expect(split.isBudgetMatch, isTrue);

    final markers = surpriseGlobeMarkers(
      presentations: presentations,
      destinationsBySlug: catalog,
    );
    expect(markers.map((m) => m.id).toSet(), {'ubud', 'uluwatu'});
  });

  test('gracefully handles missing coordinates and covers', () {
    final catalog = {
      'ubud': _dest(
        id: '11111111-1111-1111-1111-111111111111',
        slug: 'ubud',
        nameEn: 'Ubud',
        summaryEn: 'Cultural heart of Bali',
      ),
    };

    final presentations = adaptSurpriseRecommendations(
      options: options,
      destinationsBySlug: catalog,
    );
    expect(presentations, isNotEmpty);
    expect(presentations.first.coverUrl, isNull);
    expect(presentations.first.summary, isNotEmpty);

    final markers = surpriseGlobeMarkers(
      presentations: presentations,
      destinationsBySlug: catalog,
    );
    expect(markers, isEmpty);
  });

  test('split stay keeps overnight slugs and reports missing Uluwatu coords', () {
    final catalog = {
      'ubud': _dest(
        id: '11111111-1111-1111-1111-111111111111',
        slug: 'ubud',
        nameEn: 'Ubud',
        latitude: -8.5069,
        longitude: 115.2625,
      ),
      'uluwatu': _dest(
        id: '22222222-2222-2222-2222-222222222222',
        slug: 'uluwatu',
        nameEn: 'Uluwatu',
        // Staging currently omits coordinates — not an overlap bug.
      ),
    };
    final presentations = adaptSurpriseRecommendations(
      options: options,
      destinationsBySlug: catalog,
    );
    final split = presentations.firstWhere(
      (p) => p.optionId == MoneyTakesYouCandidateId.ubudUluwatuSplit.name,
    );
    expect(split.overnightSlugs, containsAll(<String>['ubud', 'uluwatu']));
    expect(split.markerSlugs, ['ubud']);
    expect(split.missingCoordinateSlugs, ['uluwatu']);
    expect(split.missingCoordinateLabels(catalog), ['Uluwatu']);
    expect(surpriseConnectionArcsForPresentation(split), isEmpty);

    final markers = surpriseGlobeMarkers(
      presentations: presentations,
      destinationsBySlug: catalog,
    );
    expect(markers.map((m) => m.id).toSet(), {'ubud'});
  });

  test('builds split-stay arcs and nearby detection when both coords exist', () {
    final catalog = {
      'ubud': _dest(
        id: '11111111-1111-1111-1111-111111111111',
        slug: 'ubud',
        nameEn: 'Ubud',
        latitude: -8.5069,
        longitude: 115.2625,
      ),
      'uluwatu': _dest(
        id: '22222222-2222-2222-2222-222222222222',
        slug: 'uluwatu',
        nameEn: 'Uluwatu',
        latitude: -8.8291,
        longitude: 115.0849,
      ),
    };
    final presentations = adaptSurpriseRecommendations(
      options: options,
      destinationsBySlug: catalog,
    );
    final split = presentations.firstWhere(
      (p) => p.optionId == MoneyTakesYouCandidateId.ubudUluwatuSplit.name,
    );
    final arcs = surpriseConnectionArcsForPresentation(split);
    expect(arcs, hasLength(1));
    expect(arcs.single.startId, 'ubud');
    expect(arcs.single.endId, 'uluwatu');

    final markers = surpriseGlobeMarkers(
      presentations: [split],
      destinationsBySlug: catalog,
    );
    expect(surpriseMarkersAreNearby(markers), isTrue);
  });

  test('singular grammar for one night and one traveler', () {
    final one = generateMoneyTakesYouOptions(
      _answers().copyWith(nights: 1, adultCount: 1, travelerCount: 1),
      publishedSlugs: {
        'ubud-village-hotel',
        'uluwatu-alila-villas',
        'ubud-sacred-monkey-forest',
      },
    );
    final catalog = {
      'ubud': _dest(
        id: '11111111-1111-1111-1111-111111111111',
        slug: 'ubud',
        nameEn: 'Ubud',
        latitude: -8.5069,
        longitude: 115.2625,
      ),
    };
    final presentations = adaptSurpriseRecommendations(
      options: one.options.isNotEmpty ? one.options : one.alternatives,
      destinationsBySlug: catalog,
      isBudgetMatch: one.options.isNotEmpty,
    );
    expect(presentations, isNotEmpty);
    expect(presentations.first.durationLabel, '1 night · 1 traveler');
  });

  test('presentationForMarkerSlug maps split markers to the owning option', () {
    final catalog = {
      'ubud': _dest(
        id: '11111111-1111-1111-1111-111111111111',
        slug: 'ubud',
        nameEn: 'Ubud',
        latitude: -8.5069,
        longitude: 115.2625,
      ),
      'uluwatu': _dest(
        id: '22222222-2222-2222-2222-222222222222',
        slug: 'uluwatu',
        nameEn: 'Uluwatu',
        latitude: -8.8291,
        longitude: 115.0849,
      ),
    };
    final presentations = adaptSurpriseRecommendations(
      options: options,
      destinationsBySlug: catalog,
    );
    final fromUluwatu = presentationForMarkerSlug(
      presentations: presentations,
      slug: 'uluwatu',
    );
    expect(fromUluwatu?.optionId, MoneyTakesYouCandidateId.ubudUluwatuSplit.name);
  });
}
