import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/phuket_planner_request.dart';
import 'package:helm_mobile/build/trip_gen/planner_rollout.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/geo/geo_city_fixtures.dart';

void main() {
  test('March month selection in December uses the coming year', () {
    final body = buildPhuketPlannerRequestBody(
      TripAnswers(
        destination: TripDestinationChoice.thailand,
        dateMode: TripDateMode.preferredMonth,
        preferredMonth: 3,
        exactStartDate: DateTime(2026, 12, 12),
        nights: 4,
      ),
      today: DateTime(2026, 12, 5),
    );
    expect(body['dateMode'], 'flexible_month');
    expect(body['preferredMonth'], 3);
    expect(body['preferredYear'], 2027);
  });

  test('maps Build answers to planner generate body', () {
    final body = buildPhuketPlannerRequestBody(
      const TripAnswers(
        destination: TripDestinationChoice.thailand,
        originatingAreaSlug: 'phuket',
        budgetEgp: 85000,
        nights: 4,
        adultCount: 2,
        childAges: [7],
        interests: {TripInterest.food, TripInterest.nature},
        pace: TripPace.balanced,
        budgetKind: TripBudgetKind.firmCap,
      ),
    );
    expect(body['destination'], 'phuket');
    expect(body['adults'], 2);
    expect(body['childrenAges'], [7]);
    expect(body['budgetAmountMinor'], 8500000);
    expect(body['budgetKind'], 'hard_cap');
    expect(body['pace'], 'balanced');
    expect(body['interests'], ['food', 'nature']);
    expect(body['clientRequestKey'], isNotEmpty);
    expect(body.containsKey('budgetAmountMinor'), isTrue);
  });

  test('budget 16950 EGP maps to 1695000 minor units', () {
    final body = buildPhuketPlannerRequestBody(
      const TripAnswers(
        destination: TripDestinationChoice.thailand,
        originatingAreaSlug: 'phuket',
        budgetEgp: 16950,
        nights: 3,
        adultCount: 2,
      ),
    );
    expect(body['budgetAmountMinor'], 1695000);
  });

  test('exact dates use local calendar Y-M-D', () {
    final body = buildPhuketPlannerRequestBody(
      TripAnswers(
        destination: TripDestinationChoice.thailand,
        originatingAreaSlug: 'phuket',
        dateMode: TripDateMode.exactDates,
        exactStartDate: DateTime(2026, 6, 15),
        exactEndDate: DateTime(2026, 6, 20),
        budgetEgp: 50000,
        nights: 5,
        adultCount: 2,
      ),
    );
    expect(body['checkIn'], '2026-06-15');
    expect(body['checkOut'], '2026-06-20');
  });

  test('omits empty childrenAges from planner body', () {
    final body = buildPhuketPlannerRequestBody(
      const TripAnswers(
        destination: TripDestinationChoice.thailand,
        originatingAreaSlug: 'phuket',
        budgetEgp: 40000,
        nights: 2,
        adultCount: 2,
      ),
    );
    expect(body.containsKey('childrenAges'), isFalse);
  });

  test('meals stay out of the payable Phuket quote', () {
    final body = buildPhuketPlannerRequestBody(
      const TripAnswers(
        destination: TripDestinationChoice.thailand,
        budgetCategories: {
          TripBudgetCategory.flights,
          TripBudgetCategory.stays,
          TripBudgetCategory.activities,
          TripBudgetCategory.meals,
          TripBudgetCategory.localTransport,
        },
        nights: 4,
        adultCount: 2,
      ),
    );
    final inclusions = (body['budgetInclusions'] as List).cast<String>();
    expect(inclusions,
        containsAll(['flights', 'stays', 'activities', 'transfers']));
    expect(inclusions, isNot(contains('meals')));
  });

  test('Bangkok to Phuket keeps Cairo as CAI and drops a cleared city', () {
    PlannerRollout.phuketAllInBudgetEnabledOverride = true;
    addTearDown(PlannerRollout.resetOverrides);

    final selected = buildPhuketPlannerRequestBody(
      TripAnswers(
        destination: TripDestinationChoice.thailand,
        originatingAreaSlug: 'bangkok',
        selectedAreaSlugs: const ['bangkok', 'phuket'],
        dateMode: TripDateMode.exactDates,
        exactStartDate: DateTime(2027, 1, 10),
        exactEndDate: DateTime(2027, 1, 16),
        nights: 6,
        adultCount: 2,
        budgetEgp: 120000,
        departureCity: 'Cairo, Egypt',
        departureCityId: seedCairoCityId,
      ),
    );
    expect(selected['departureAirportCode'], 'CAI');
    expect(selected['checkIn'], '2027-01-10');
    expect(selected['checkOut'], '2027-01-16');
    expect(selected['budgetAmountMinor'], 12000000);
    final segments = selected['segments'] as List<dynamic>;
    expect(segments.first['destination'], 'bangkok');
    expect(segments.last['destination'], 'phuket');

    expect(
      () => buildPhuketPlannerRequestBody(
        TripAnswers(
          destination: TripDestinationChoice.thailand,
          originatingAreaSlug: 'bangkok',
          selectedAreaSlugs: const ['bangkok', 'phuket'],
          dateMode: TripDateMode.exactDates,
          exactStartDate: DateTime(2027, 1, 10),
          exactEndDate: DateTime(2027, 1, 16),
          nights: 6,
          adultCount: 2,
          budgetEgp: 120000,
        ),
      ),
      throwsStateError,
    );
  });

  test('surprise handoff uses help_me_choose destination', () {
    final body = buildPhuketPlannerRequestBody(
      const TripAnswers(destination: TripDestinationChoice.surprise),
      surpriseHandoff: true,
    );
    expect(body['destination'], 'help_me_choose');
  });

  test('checkout payment keys stay stable for the same offer and booking', () {
    const fingerprint = 'offer-fingerprint-abc123';
    expect(
      checkoutPayClientRequestKey({'offerFingerprint': fingerprint}),
      fingerprint,
    );
    expect(
      checkoutPayClientRequestKey({'offerFingerprint': fingerprint}),
      checkoutPayClientRequestKey({'offerFingerprint': fingerprint}),
    );
    expect(
      checkoutBalanceClientRequestKey('11111111-1111-4111-8111-111111111111'),
      'balance-11111111-1111-4111-8111-111111111111',
    );
  });
}
