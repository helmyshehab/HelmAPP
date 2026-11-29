import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner_destination_eligibility.dart';

void main() {
  test('only ubud is planner-supported in the temporary allowlist', () {
    expect(isTripPlannerDestinationSlugSupported('ubud'), isTrue);
    expect(isTripPlannerDestinationSlugSupported('Ubud'), isTrue);
    expect(isTripPlannerDestinationSlugSupported('istanbul'), isFalse);
    expect(isTripPlannerDestinationSlugSupported(''), isFalse);
  });

  test('maps supported slugs to TripDestinationChoice', () {
    expect(tripDestinationChoiceForSlug('ubud'), TripDestinationChoice.ubud);
    expect(tripDestinationChoiceForSlug('istanbul'), isNull);
    expect(
      tripDestinationSlugForChoice(TripDestinationChoice.ubud),
      'ubud',
    );
    expect(
      tripDestinationSlugForChoice(TripDestinationChoice.surprise),
      isNull,
    );
  });
}
