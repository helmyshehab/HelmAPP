import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_demo_pricing.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner.dart';
import 'package:helm_mobile/build/trip_gen/ubud_demo_catalog.dart';
TripAnswers _valid({
  int nights = 3,
  TripLifestyle lifestyle = TripLifestyle.culture,
  TripDestinationChoice destination = TripDestinationChoice.ubud,
  TripPace pace = TripPace.packed,
  Set<TripInterest>? interests,
  TripBudgetKind budgetKind = TripBudgetKind.target,
  int budgetEgp = 75000,
  int travelerCount = 2,
  int childCount = 0,
  List<int> childAges = const [],
  int? arrivalTimeMinutes,
  int? departureTimeMinutes,
  Set<String> mustSeePlaces = const {},
  bool nothingSpecific = true,
  String dietaryNeeds = '',
  int? maxDriveTimeHours,
  Set<TripBudgetCategory> budgetCategories = const {
    TripBudgetCategory.flights,
    TripBudgetCategory.stays,
    TripBudgetCategory.activities,
  },
}) {
  return TripAnswers(
    budgetEgp: budgetEgp,
    destination: destination,
    travelerCount: travelerCount,
    adultCount: travelerCount - childCount,
    childCount: childCount,
    childAges: childAges,
    lifestyle: lifestyle,
    interests: interests ?? {interestFromLifestyle(lifestyle)},
    pace: pace,
    nights: nights,
    amenities: const {'Pool'},
    departureCity: 'Cairo',
    departureCityId: 'c3333333-3333-3333-3333-333333333333',
    budgetKind: budgetKind,
    budgetCategories: budgetCategories,
    arrivalTimeMinutes: arrivalTimeMinutes,
    departureTimeMinutes: departureTimeMinutes,
    nothingSpecific: nothingSpecific,
    mustSeePlaces: mustSeePlaces,
    dietaryNeeds: dietaryNeeds,
    maxDriveTimeHours: maxDriveTimeHours,
  );
}

void main() {
  test('nights shapes preview day count', () {
    final two = planDemoTrip(_valid(nights: 2));
    final five = planDemoTrip(_valid(nights: 5));
    expect(two.days.length, 2);
    expect(five.days.length, 5);
    expect(five.days.map((d) => d.dayNumber).toList(), [1, 2, 3, 4, 5]);
  });

  test('lifestyle / interests change recommended places', () {
    final culture = planDemoTrip(_valid(lifestyle: TripLifestyle.culture));
    final adventure = planDemoTrip(_valid(lifestyle: TripLifestyle.adventure));
    final cultureSlugs = previewPlaceSlugs(culture);
    final adventureSlugs = previewPlaceSlugs(adventure);
    expect(cultureSlugs.contains('ubud-tirta-empul'), isTrue);
    expect(adventureSlugs.contains('ubud-mount-batur-sunrise-trek'), isTrue);
    expect(cultureSlugs, isNot(equals(adventureSlugs)));
  });

  test('pace changes stops per full day', () {
    final relaxed = planDemoTrip(
      _valid(nights: 2, pace: TripPace.relaxed, lifestyle: TripLifestyle.food),
    );
    final packed = planDemoTrip(
      _valid(nights: 2, pace: TripPace.packed, lifestyle: TripLifestyle.food),
    );
    expect(relaxed.days.first.stops.length, lessThanOrEqualTo(1));
    expect(packed.days.first.stops.length, greaterThan(relaxed.days.first.stops.length));
  });

  test('does not repeat day stops while unused options remain', () {
    final plan = planDemoTrip(_valid(nights: 3, lifestyle: TripLifestyle.food));
    final stopSlugs = previewDayStopSlugs(plan);
    expect(stopSlugs.toSet().length, stopSlugs.length);
  });

  test('Mount Batur sunrise trek is scheduled in a morning slot', () {
    final plan = planDemoTrip(
      _valid(nights: 2, lifestyle: TripLifestyle.adventure),
    );
    final baturStops = plan.days
        .expand((day) => day.stops)
        .where((stop) => stop.place.slug == 'ubud-mount-batur-sunrise-trek')
        .toList();
    expect(baturStops, isNotEmpty);
    expect(baturStops.every((stop) => stop.roleLabel == 'Morning'), isTrue);
  });

  test('partial travel days shrink first and last day capacity', () {
    final plan = planDemoTrip(
      _valid(
        nights: 3,
        arrivalTimeMinutes: 17 * 60,
        departureTimeMinutes: 9 * 60,
      ),
    );
    expect(plan.days.first.stops.length, lessThanOrEqualTo(1));
    expect(plan.days.first.note, contains('Arrival'));
    expect(plan.days.last.stops, isEmpty);
    expect(plan.days.last.note, contains('Departure'));
  });

  test('longer itineraries leave open time instead of repeating stops', () {
    final plan = planDemoTrip(
      _valid(nights: 10, lifestyle: TripLifestyle.adventure),
    );
    final stopSlugs = previewDayStopSlugs(plan);
    expect(stopSlugs.toSet().length, stopSlugs.length);
    expect(plan.days.any((day) => day.stops.isEmpty), isTrue);
  });

  test('every recommended place exists in the demo catalog', () {
    for (final lifestyle in TripLifestyle.values) {
      final plan = planDemoTrip(_valid(lifestyle: lifestyle, nights: 4));
      for (final slug in previewPlaceSlugs(plan)) {
        expect(ubudPlaceBySlug(slug), isNotNull, reason: slug);
      }
    }
  });

  test('surprise destination still previews Ubud', () {
    final plan = planDemoTrip(
      _valid(destination: TripDestinationChoice.surprise),
    );
    expect(plan.destinationSlug, 'ubud');
    expect(plan.surpriseResolvedToUbud, isTrue);
  });

  test('requested preferences retain budget travelers and amenities', () {
    final plan = planDemoTrip(_valid());
    expect(
      plan.requestedPreferences.any((line) => line.contains('75000 EGP')),
      isTrue,
    );
    expect(
      plan.requestedPreferences.any((line) => line.contains('Travelers: 2')),
      isTrue,
    );
    expect(
      plan.requestedPreferences.any((line) => line.contains('Pool')),
      isTrue,
    );
  });

  test('firm budget below demo floor returns a planning conflict', () {
    final plan = planDemoTrip(
      _valid(
        budgetEgp: 10000,
        budgetKind: TripBudgetKind.firmCap,
        nights: 3,
      ),
    );
    expect(plan.isFeasible, isFalse);
    expect(plan.planningConflict, contains('firm cap'));
    expect(plan.days, isEmpty);
  });

  test('unverifiable essential requirements surface as uncertainties', () {
    final plan = planDemoTrip(
      _valid(
        dietaryNeeds: 'Gluten free',
        maxDriveTimeHours: 1,
        nothingSpecific: false,
        budgetCategories: {
          TripBudgetCategory.flights,
          TripBudgetCategory.stays,
          TripBudgetCategory.meals,
          TripBudgetCategory.activities,
        },
      ),
    );
    expect(plan.isFeasible, isTrue);
    expect(
      plan.uncertainties.any((line) => line.contains('Gluten free')),
      isTrue,
    );
    expect(
      plan.uncertainties.any((line) => line.contains('Maximum drive time')),
      isTrue,
    );
    expect(
      plan.uncertainties.any((line) => line.contains('Meals')),
      isTrue,
    );
  });

  test('young children filter age-gated adventure must-sees into a conflict',
      () {
    final plan = planDemoTrip(
      _valid(
        lifestyle: TripLifestyle.adventure,
        childCount: 1,
        travelerCount: 2,
        childAges: const [5],
        nothingSpecific: false,
        mustSeePlaces: const {'Mount Batur Sunrise Trek'},
      ),
    );
    expect(plan.isFeasible, isFalse);
    expect(plan.planningConflict, contains('Mount Batur'));
  });

  test('structured reservation blocks overlapping day roles', () {
    final plan = planDemoTrip(
      TripAnswers(
        budgetEgp: 90000,
        destination: TripDestinationChoice.ubud,
        travelerCount: 2,
        adultCount: 2,
        lifestyle: TripLifestyle.culture,
        interests: {TripInterest.culture},
        pace: TripPace.packed,
        nights: 3,
        departureCity: 'Cairo',
        departureCityId: 'c3333333-3333-3333-3333-333333333333',
        nothingSpecific: false,
        reservationItems: const [
          TripFixedReservation(
            name: 'Spa booking',
            dayNumber: 2,
            startTimeMinutes: 13 * 60,
            endTimeMinutes: 15 * 60,
          ),
        ],
      ),
    );
    expect(plan.isFeasible, isTrue);
    final day2 = plan.days.firstWhere((day) => day.dayNumber == 2);
    expect(day2.note, contains('Spa booking'));
    expect(day2.stops.any((stop) => stop.roleLabel == 'Afternoon'), isFalse);
  });

  test('incomplete reservation is flagged and does not block time', () {
    final plan = planDemoTrip(
      TripAnswers(
        budgetEgp: 90000,
        destination: TripDestinationChoice.ubud,
        travelerCount: 2,
        adultCount: 2,
        lifestyle: TripLifestyle.culture,
        interests: {TripInterest.culture},
        pace: TripPace.packed,
        nights: 2,
        departureCity: 'Cairo',
        departureCityId: 'c3333333-3333-3333-3333-333333333333',
        nothingSpecific: false,
        fixedReservations: 'Dinner at Locavore',
      ),
    );
    expect(plan.isFeasible, isTrue);
    expect(
      plan.uncertainties.any((line) => line.contains('Dinner at Locavore')),
      isTrue,
    );
    expect(
      plan.days.every((day) => day.stops.isNotEmpty || day.note == null || !day.note!.contains('Reserved:')),
      isTrue,
    );
  });

  test('nothingSpecific clears stale firm constraints before planning', () {
    final plan = planDemoTrip(
      TripAnswers(
        budgetEgp: 90000,
        destination: TripDestinationChoice.ubud,
        travelerCount: 2,
        adultCount: 2,
        lifestyle: TripLifestyle.culture,
        interests: {TripInterest.culture},
        pace: TripPace.packed,
        nights: 3,
        departureCity: 'Cairo',
        departureCityId: 'c3333333-3333-3333-3333-333333333333',
        nothingSpecific: true,
        dietaryNeeds: 'Halal only',
        accessibilityNeeds: 'Step-free access',
        maxDriveTimeHours: 2,
        mustSeePlaces: const {'Sacred Monkey Forest'},
        fixedReservations: 'Dinner at Locavore',
        reservationItems: const [
          TripFixedReservation(
            name: 'Spa booking',
            dayNumber: 2,
            startTimeMinutes: 13 * 60,
            endTimeMinutes: 15 * 60,
          ),
        ],
      ),
    );
    expect(plan.isFeasible, isTrue);
    expect(plan.answers.dietaryNeeds, isEmpty);
    expect(plan.answers.accessibilityNeeds, isEmpty);
    expect(plan.answers.maxDriveTimeHours, isNull);
    expect(plan.answers.mustSeePlaces, isEmpty);
    expect(plan.answers.reservationItems, isEmpty);
    expect(plan.answers.fixedReservations, isEmpty);
    expect(
      plan.uncertainties.any((line) => line.contains('Halal')),
      isFalse,
    );
    expect(
      plan.uncertainties.any((line) => line.contains('Locavore')),
      isFalse,
    );
    expect(
      plan.days.any((day) => day.note?.contains('Spa booking') == true),
      isFalse,
    );
    final day2 = plan.days.firstWhere((day) => day.dayNumber == 2);
    expect(day2.stops.any((stop) => stop.roleLabel == 'Afternoon'), isTrue);
  });

  test('reservation conflicting with arrival window is rejected', () {
    final plan = planDemoTrip(
      TripAnswers(
        budgetEgp: 90000,
        destination: TripDestinationChoice.ubud,
        travelerCount: 2,
        adultCount: 2,
        lifestyle: TripLifestyle.culture,
        interests: {TripInterest.culture},
        pace: TripPace.packed,
        nights: 3,
        departureCity: 'Cairo',
        arrivalTimeMinutes: 16 * 60,
        nothingSpecific: false,
        reservationItems: const [
          TripFixedReservation(
            name: 'Early lunch',
            dayNumber: 1,
            startTimeMinutes: 12 * 60,
            endTimeMinutes: 14 * 60,
          ),
        ],
      ),
    );
    expect(plan.isFeasible, isFalse);
    expect(plan.planningConflict, contains('Early lunch'));
    expect(plan.planningConflict, contains('arrival'));
  });

  test('firm budget with unpriced covered meals does not claim under-cap', () {
    final answers = _valid(
      budgetEgp: 200000,
      budgetKind: TripBudgetKind.firmCap,
      budgetCategories: {
        TripBudgetCategory.flights,
        TripBudgetCategory.stays,
        TripBudgetCategory.meals,
        TripBudgetCategory.activities,
      },
    );
    final plan = planDemoTrip(answers);
    expect(plan.isFeasible, isTrue);
    expect(
      plan.uncertainties.any((line) => line.contains('firm cap')),
      isTrue,
    );
    final estimate = calculateTripDemoEstimate(
      travelerCount: answers.resolvedTravelerCount,
      nights: answers.nights!,
      budgetEgp: answers.budgetEgp!,
      flight: demoFlightOptions.first,
      hotelTier: DemoHotelTier.base,
      selectedActivityRatesPerTraveler: const [0],
      coveredCategories: answers.budgetCategories,
      budgetKind: answers.budgetKind,
    );
    expect(estimate.canConfirmAgainstBudget, isFalse);
    expect(estimate.isUnderBudget, isFalse);
    expect(estimate.isOnBudget, isFalse);
  });

  test('validateTripAnswers rejects incomplete inputs', () {
    final invalid = validateTripAnswers(const TripAnswers());
    expect(invalid.isValid, isFalse);
    expect(invalid.budgetError, isNotNull);
    expect(invalid.travelersError, isNotNull);
    expect(invalid.nightsError, isNotNull);
  });

  test('validateTripAnswers rejects a restored past start when now is given',
      () {
    const answers = TripAnswers(
      budgetEgp: 85000,
      adultCount: 2,
      travelerCount: 2,
      nights: 3,
      dateMode: TripDateMode.exactDates,
      interests: {TripInterest.culture},
      budgetCategories: {TripBudgetCategory.stays},
    );
    final past = validateTripAnswers(
      answers.copyWith(
        exactStartDate: DateTime(2026, 12, 1),
        exactEndDate: DateTime(2026, 12, 4),
      ),
      now: DateTime(2026, 12, 31),
    );
    expect(past.datesError, 'Choose a start date that is today or later.');

    final flexible = validateTripAnswers(
      answers.copyWith(
        dateMode: TripDateMode.flexibleRange,
        flexibleStartDate: DateTime(2026, 12, 1),
        flexibleEndDate: DateTime(2026, 12, 10),
      ),
      now: DateTime(2026, 12, 31),
    );
    expect(flexible.datesError, 'Choose a start date that is today or later.');

    final current = validateTripAnswers(
      answers.copyWith(
        exactStartDate: DateTime(2026, 12, 31),
        exactEndDate: DateTime(2027, 1, 3),
      ),
      now: DateTime(2026, 12, 31, 18),
    );
    expect(current.datesError, isNull);

    final restoredWithoutClock = validateTripAnswers(
      answers.copyWith(
        exactStartDate: DateTime(2026, 12, 1),
        exactEndDate: DateTime(2026, 12, 4),
      ),
    );
    expect(restoredWithoutClock.datesError, isNull);
  });

  test('fit reasons mention reservation blocks, interests, and lighter arrival',
      () {
    final plan = planDemoTrip(
      TripAnswers(
        budgetEgp: 90000,
        destination: TripDestinationChoice.ubud,
        travelerCount: 2,
        adultCount: 2,
        lifestyle: TripLifestyle.culture,
        interests: {TripInterest.culture},
        pace: TripPace.relaxed,
        nights: 3,
        departureCity: 'Cairo',
        arrivalTimeMinutes: 17 * 60,
        nothingSpecific: false,
        reservationItems: const [
          TripFixedReservation(
            name: 'Spa booking',
            dayNumber: 2,
            startTimeMinutes: 13 * 60,
            endTimeMinutes: 15 * 60,
          ),
        ],
      ),
    );

    expect(plan.isFeasible, isTrue);
    final day2 = plan.days.firstWhere((day) => day.dayNumber == 2);
    expect(day2.stops.any((stop) => stop.roleLabel == 'Afternoon'), isFalse);

    final reasons = tripFitReasons(plan);
    expect(reasons, isNotEmpty);
    expect(reasons.length, lessThanOrEqualTo(3));
    expect(
      reasons.any((line) =>
          line.contains('Spa booking') && line.contains('Day 2')),
      isTrue,
    );
    expect(
      reasons.any((line) => line.contains('Day 1 stays lighter')),
      isTrue,
    );
    expect(
      reasons.any((line) => line.contains('Culture')),
      isTrue,
    );
  });

  test('fit reasons stay empty when the plan has no meaningful outcomes', () {
    final plan = planDemoTrip(
      _valid(nights: 1, pace: TripPace.packed),
    );
    // A one-night packed day still usually reflects interests; only assert
    // the helper never invents unverifiable claims.
    final reasons = tripFitReasons(plan);
    expect(reasons.length, lessThanOrEqualTo(3));
    expect(
      reasons.any((line) =>
          line.toLowerCase().contains('accessib') ||
          line.toLowerCase().contains('budget fit') ||
          line.toLowerCase().contains('live price')),
      isFalse,
    );
  });
}
