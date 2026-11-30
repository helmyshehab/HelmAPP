import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_planner_destination_eligibility.dart';

void main() {
  test('Bali areas are planner-supported; Istanbul is not', () {
    expect(isTripPlannerDestinationSlugSupported('ubud'), isTrue);
    expect(isTripPlannerDestinationSlugSupported('uluwatu'), isTrue);
    expect(isTripPlannerDestinationSlugSupported('canggu'), isTrue);
    expect(isTripPlannerDestinationSlugSupported('seminyak'), isTrue);
    expect(isTripPlannerDestinationSlugSupported('istanbul'), isFalse);
    expect(isTripPlannerDestinationSlugSupported(''), isFalse);
  });

  test('maps Bali slugs to the Bali umbrella TripDestinationChoice', () {
    expect(tripDestinationChoiceForSlug('ubud'), TripDestinationChoice.ubud);
    expect(tripDestinationChoiceForSlug('uluwatu'), TripDestinationChoice.ubud);
    expect(tripDestinationChoiceForSlug('canggu'), TripDestinationChoice.ubud);
    expect(tripDestinationChoiceForSlug('seminyak'), TripDestinationChoice.ubud);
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

  test('day-visit areas carry an explicit overnight label', () {
    expect(tripPlannerDestinationSupportLabel('ubud'), isNull);
    expect(tripPlannerDestinationSupportLabel('uluwatu'), isNull);
    expect(
      tripPlannerDestinationSupportLabel('canggu'),
      contains('Day visits'),
    );
    expect(
      tripPlannerDestinationSupportLabel('seminyak'),
      contains('overnight'),
    );
    expect(
      tripPlannerDestinationSupportLabel('istanbul'),
      'Planning coming soon',
    );
  });
}
