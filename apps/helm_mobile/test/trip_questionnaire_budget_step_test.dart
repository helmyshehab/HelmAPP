import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_egp_input.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_budget_step.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  for (final (name, theme) in <(String, ThemeData)>[
    ('light', HelmTheme.light()),
    ('dark', HelmTheme.dark()),
  ]) {
    testWidgets('budget step layout and derived average in $name',
        (tester) async {
      final budget = TextEditingController(text: TripEgpInput.format(85000));
      final departure = TextEditingController(text: 'Cairo');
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
                    departureController: departure,
                    onBudgetTextChanged: () {},
                    onDepartureChanged: () {},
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
      departure.dispose();
    });
  }

  testWidgets('narrow width keeps two-column coverage cards', (tester) async {
    final budget = TextEditingController();
    final departure = TextEditingController();
    addTearDown(budget.dispose);
    addTearDown(departure.dispose);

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
              departureController: departure,
              onBudgetTextChanged: () {},
              onDepartureChanged: () {},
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
}
