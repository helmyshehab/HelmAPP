import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_api_client/helm_api_client.dart';
import 'package:helm_mobile/build/trip_gen/phuket_planner_eligibility.dart';
import 'package:helm_mobile/build/trip_gen/planner_rollout.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_egp_input.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_budget_step.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'geo_cities_fixture.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  HelmApiClient geoClient() => HelmApiClient(
        baseUrl: 'https://api.test',
        httpClient: MockClient((request) async {
          final geo = maybeGeoFixtureResponse(request);
          if (geo != null) return geo;
          return http.Response('unexpected', 500);
        }),
      );

  for (final (name, theme) in <(String, ThemeData)>[
    ('light', HelmTheme.light()),
    ('dark', HelmTheme.dark()),
  ]) {
    testWidgets('budget step layout and derived average in $name',
        (tester) async {
      final budget = TextEditingController(text: TripEgpInput.format(85000));
      var answers = const TripAnswers(
        budgetEgp: 85000,
        adultCount: 2,
        travelerCount: 2,
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: theme,
          home: Scaffold(
            body: StatefulBuilder(
              builder: (context, setState) {
                return SingleChildScrollView(
                  child: TripQuestionnaireBudgetStep(
                    answers: answers,
                    budgetController: budget,
                    apiClient: geoClient(),
                    onBudgetTextChanged: () {},
                    onDepartureChanged: (selection) {
                      setState(() {
                        answers = selection == null
                            ? answers.copyWith(
                                clearDepartureCity: true,
                                clearDepartureCityId: true,
                              )
                            : answers.copyWith(
                                departureCity: selection.label,
                                departureCityId: selection.id,
                              );
                      });
                    },
                    onAnswersChanged: (next) {
                      setState(() => answers = next);
                    },
                  ),
                );
              },
            ),
          ),
        ),
      );

      expect(find.text('Your journey, your budget.'), findsOneWidget);
      expect(
        find.text("Let's find the possibilities within it."),
        findsOneWidget,
      );
      expect(
        find.text('Average per traveler · EGP 42,500'),
        findsOneWidget,
      );
      expect(find.text('A little flexible'), findsOneWidget);
      expect(find.text('Keep it within budget'), findsOneWidget);
      expect(find.byKey(const Key('trip-departure-city')), findsOneWidget);

      await tester.tap(find.byKey(const Key('trip-budget-category-flights')));
      await tester.pumpAndSettle();
      expect(answers.budgetCategories.contains(TripBudgetCategory.flights), isFalse);
      expect(find.byKey(const Key('trip-departure-city')), findsNothing);

      await tester.tap(find.byKey(const Key('trip-budget-kind-firm')));
      await tester.pumpAndSettle();
      expect(answers.budgetKind, TripBudgetKind.firmCap);

      budget.dispose();
    });
  }

  testWidgets('narrow width keeps two-column coverage cards', (tester) async {
    final budget = TextEditingController();
    addTearDown(budget.dispose);

    await tester.binding.setSurfaceSize(const Size(320, 800));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: Scaffold(
          body: SingleChildScrollView(
            child: TripQuestionnaireBudgetStep(
              answers: const TripAnswers(adultCount: 1, travelerCount: 1),
              budgetController: budget,
              apiClient: geoClient(),
              onBudgetTextChanged: () {},
              onDepartureChanged: (_) {},
              onAnswersChanged: (_) {},
            ),
          ),
        ),
      ),
    );

    final flights = tester.getSize(
      find.byKey(const Key('trip-budget-category-flights')),
    );
    final stays = tester.getSize(
      find.byKey(const Key('trip-budget-category-stays')),
    );
    expect(flights.height, 88);
    expect(stays.height, 88);
    expect((flights.width - stays.width).abs(), lessThan(1));
  });

  testWidgets('required flights stay selected and explain why', (tester) async {
    final budget = TextEditingController(text: TripEgpInput.format(150000));
    addTearDown(budget.dispose);
    var answers = const TripAnswers(
      budgetEgp: 150000,
      adultCount: 2,
      travelerCount: 2,
    );
    var changes = 0;

    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: Scaffold(
          body: StatefulBuilder(
            builder: (context, setState) => SingleChildScrollView(
              child: TripQuestionnaireBudgetStep(
                answers: answers,
                budgetController: budget,
                apiClient: geoClient(),
                flightsRequired: true,
                onBudgetTextChanged: () {},
                onDepartureChanged: (_) {},
                onAnswersChanged: (next) {
                  changes += 1;
                  setState(() => answers = next);
                },
              ),
            ),
          ),
        ),
      ),
    );

    expect(
      find.byKey(TripQuestionnaireBudgetStep.flightsRequiredKey),
      findsOneWidget,
    );
    await tester.tap(find.byKey(const Key('trip-budget-category-flights')));
    await tester.pumpAndSettle();
    expect(changes, 0);
    expect(answers.budgetCategories.contains(TripBudgetCategory.flights), isTrue);
    expect(find.byKey(const Key('trip-departure-city')), findsOneWidget);

    await tester.tap(find.byKey(const Key('trip-budget-category-stays')));
    await tester.pumpAndSettle();
    expect(answers.budgetCategories.contains(TripBudgetCategory.stays), isFalse);
  });

  group('plannerRequiresFlights', () {
    tearDown(PlannerRollout.resetOverrides);

    const phuket = TripAnswers(
      destination: TripDestinationChoice.thailand,
      originatingAreaSlug: 'phuket',
      budgetCategories: {TripBudgetCategory.stays},
    );

    test('all-in Thailand planner builds require and restore flights', () {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketAllInBudgetEnabledOverride = true;
      PlannerRollout.phuketLiveItineraryEnabledOverride = false;
      expect(plannerRequiresFlights(phuket), isTrue);
      expect(
        withPlannerRequiredCoverage(phuket).budgetCategories,
        containsAll({TripBudgetCategory.flights, TripBudgetCategory.stays}),
      );
    });

    test('flights stay optional without an all-in or live mode', () {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketAllInBudgetEnabledOverride = false;
      PlannerRollout.phuketLiveItineraryEnabledOverride = false;
      expect(plannerRequiresFlights(phuket), isFalse);
      expect(withPlannerRequiredCoverage(phuket), same(phuket));
    });

    test('flights stay optional outside the Thailand planner', () {
      PlannerRollout.phuketPlannerEnabledOverride = true;
      PlannerRollout.phuketAllInBudgetEnabledOverride = true;
      const ubud = TripAnswers(
        originatingAreaSlug: 'ubud',
        budgetCategories: {TripBudgetCategory.stays},
      );
      expect(plannerRequiresFlights(ubud), isFalse);
    });
  });
}
