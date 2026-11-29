import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/overnight_stops.dart';
import 'package:helm_mobile/build/trip_gen/suggested_route.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/geo/geo_city_fixtures.dart';

TripAnswers _sixNight({Set<TripInterest>? interests}) {
  return TripAnswers(
    budgetEgp: 120000,
    budgetKind: TripBudgetKind.target,
    budgetCategories: const {
      TripBudgetCategory.flights,
      TripBudgetCategory.stays,
      TripBudgetCategory.activities,
    },
    destination: TripDestinationChoice.ubud,
    travelerCount: 2,
    adultCount: 2,
    lifestyle: TripLifestyle.culture,
    interests: interests ?? {TripInterest.culture, TripInterest.nature},
    pace: TripPace.balanced,
    nights: 6,
    departureCity: 'Cairo',
    departureCityId: seedCairoCityId,
    nothingSpecific: true,
  );
}

void main() {
  const publishedWithSplit = {
    'ubud-village-hotel',
    'ubud-capella-ubud',
    'uluwatu-alila-villas',
    'canggu-echo-beach',
    'seminyak-petitenget-beach',
    'ubud-donna',
  };

  test('short trips recommend a single area by default', () {
    final proposal = buildSuggestedRoute(
      answers: _sixNight().copyWith(nights: 2),
      publishedSlugs: {
        ...publishedWithSplit,
        'ubud-komaneka-bisma',
      },
      primaryLodgingSlug: 'ubud-komaneka-bisma',
    );
    expect(recommendsSplitByDefault(2), isFalse);
    expect(proposal.splitStay, isFalse);
    expect(proposal.canSplit, isTrue);
    expect(proposal.overnightStops.single.lodgingSlug, 'ubud-komaneka-bisma');
    expect(
      proposal.dayVisits.where((v) => v.kind == 'dayVisit'),
      isEmpty,
    );
  });

  test('six-night split defaults to 3+3 Ubud then Uluwatu with move day 4', () {
    final proposal = buildSuggestedRoute(
      answers: _sixNight(),
      publishedSlugs: publishedWithSplit,
      primaryLodgingSlug: 'ubud-village-hotel',
    );
    expect(recommendsSplitByDefault(6), isTrue);

    expect(proposal.canSplit, isTrue);
    expect(proposal.splitStay, isTrue);
    expect(proposal.overnightStops, hasLength(2));
    expect(proposal.overnightStops.first.areaLabel, 'Ubud');
    expect(proposal.overnightStops.first.nightCount, 3);
    expect(proposal.overnightStops.last.areaLabel, 'Uluwatu');
    expect(proposal.overnightStops.last.fromNight, 4);
    expect(isOvernightMoveDay(proposal.overnightStops, 4), isTrue);
    expect(
      proposal.dayVisits.where((v) => v.kind == 'dayVisit'),
      isNotEmpty,
    );
    expect(
      proposal.overnightStops,
      isNot(contains(predicate<OvernightStop>((s) => s.areaLabel == 'Canggu'))),
    );
  });

  test('without published Uluwatu lodging, only single-area is offered', () {
    final proposal = buildSuggestedRoute(
      answers: _sixNight(),
      publishedSlugs: {'ubud-village-hotel', 'canggu-echo-beach'},
      preferSplit: true,
    );

    expect(proposal.canSplit, isFalse);
    expect(proposal.splitStay, isFalse);
    expect(proposal.sparseCoverageNote, isNotNull);
    expect(proposal.overnightStops, hasLength(1));
  });

  test('Nightlife sparse note when donna is unpublished', () {
    final proposal = buildSuggestedRoute(
      answers: _sixNight(interests: {TripInterest.nightlife}),
      publishedSlugs: {
        'ubud-village-hotel',
        'uluwatu-alila-villas',
      },
      preferSplit: false,
    );

    expect(proposal.sparseCoverageNote, contains('Nightlife'));
  });

  test('rebalance keeps areas when nights change', () {
    final previous = ubudThenUluwatuSixNightStops();
    final next = rebalanceSuggestedRoute(
      answers: _sixNight().copyWith(nights: 8),
      publishedSlugs: publishedWithSplit,
      previousStops: previous,
    );

    expect(next.splitStay, isTrue);
    expect(next.overnightStops.first.areaLabel, 'Ubud');
    expect(next.overnightStops.last.areaLabel, 'Uluwatu');
    expect(next.overnightStops.last.toNight, 8);
    expect(next.adjustmentNote, isNotNull);
  });

  test('day visits attach without adding overnight bases', () {
    final answers = _sixNight();
    final proposal = buildSuggestedRoute(
      answers: answers,
      publishedSlugs: publishedWithSplit,
      preferSplit: true,
    );
    final plan = applySuggestedDayVisitsToPlan(
      planDemoTrip(answers),
      proposal.dayVisits,
      overnightStops: proposal.overnightStops,
    );

    final daySlugs = {
      for (final day in plan.days)
        for (final stop in day.stops) stop.place.slug,
    };
    expect(daySlugs, contains('canggu-echo-beach'));
    expect(proposal.overnightStops, hasLength(2));
  });

  test('older drafts without nightlife still parse via TripInterest.values', () {
    expect(TripInterest.values.map((e) => e.name), contains('nightlife'));
    expect(
      interestLabel(TripInterest.nightlife),
      'Nightlife',
    );
  });
}
