import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/phuket_planner_eligibility.dart';
import 'package:helm_mobile/build/trip_gen/planner_rollout.dart';
import 'package:helm_mobile/build/trip_gen/route_intent.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';

void main() {
  tearDown(PlannerRollout.resetOverrides);

  test('planner flag defaults off without dart-define', () {
    expect(PlannerRollout.isPhuketPlannerEnabled, isFalse);
    expect(PlannerRollout.isPhuketAllInBudgetEnabled, isFalse);
    expect(isPhuketPlannerBuild(const TripAnswers(
      destination: TripDestinationChoice.thailand,
      originatingAreaSlug: 'phuket',
    )), isFalse);
  });

  test('phuket build eligibility respects test override', () {
    PlannerRollout.phuketPlannerEnabledOverride = true;
    expect(
      isPhuketPlannerBuild(
        const TripAnswers(
          destination: TripDestinationChoice.thailand,
          originatingAreaSlug: 'phuket',
          routeIntent: TripRouteIntent.stayOne,
        ),
      ),
      isTrue,
    );
    expect(
      isPhuketPlannerBuild(
        const TripAnswers(
          destination: TripDestinationChoice.ubud,
          originatingAreaSlug: 'ubud',
        ),
      ),
      isFalse,
    );
  });

  test('Thailand planner slugs match Explore plannable Bangkok and Phuket', () {
    expect(thailandPlannerDestinationSlugs, {'bangkok', 'phuket'});
    PlannerRollout.phuketPlannerEnabledOverride = true;
    expect(
      isPhuketPlannerBuild(
        const TripAnswers(
          destination: TripDestinationChoice.thailand,
          originatingAreaSlug: 'chiang-mai',
          routeIntent: TripRouteIntent.stayOne,
        ),
      ),
      isFalse,
    );
  });
}