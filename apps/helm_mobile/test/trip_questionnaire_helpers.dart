import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// Walks the six-step Build questionnaire to the final submit button.
///
/// Leaves the tester on the last step with required fields filled.
Future<void> fillTripQuestionnaire(
  WidgetTester tester, {
  String budget = '85000',
  String adults = '2',
  String children = '0',
  String nights = '2',
  String departureCity = 'Cairo',
  String? interestKey,
  String? paceKey = 'trip-pace-packed',
  bool firmBudget = false,
  bool includeMeals = false,
  String? mustSeeLabel,
  String? dietaryNeeds,
  String? accessibilityNeeds,
  String? maxDriveHours,
}) async {
  // Step 1 — destination + departure
  await tester.enterText(
    find.byKey(const Key('trip-departure-city')),
    departureCity,
  );
  await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
  await tester.pumpAndSettle();

  // Step 2 — when
  await tester.enterText(find.byKey(const Key('trip-nights')), nights);
  await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
  await tester.pumpAndSettle();

  // Step 3 — who
  await tester.enterText(find.byKey(const Key('trip-travelers')), adults);
  await tester.enterText(find.byKey(const Key('trip-children')), children);
  await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
  await tester.pumpAndSettle();

  // Step 4 — budget
  await tester.enterText(find.byKey(const Key('trip-budget')), budget);
  if (includeMeals) {
    final meals = find.byKey(const Key('trip-budget-category-meals'));
    await tester.ensureVisible(meals);
    await tester.tap(meals);
    await tester.pumpAndSettle();
  }
  if (firmBudget) {
    final firm = find.byKey(const Key('trip-budget-kind-firm'));
    await tester.ensureVisible(firm);
    await tester.tap(firm);
    await tester.pumpAndSettle();
  }
  await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
  await tester.pumpAndSettle();

  // Step 5 — interests + pace
  if (interestKey != null) {
    final adventure = find.byKey(Key(interestKey));
    await tester.ensureVisible(adventure);
    await tester.tap(adventure);
    await tester.pumpAndSettle();
  }
  if (paceKey != null) {
    final pace = find.byKey(Key(paceKey));
    await tester.ensureVisible(pace);
    await tester.tap(pace);
    await tester.pumpAndSettle();
  }
  await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
  await tester.pumpAndSettle();

  // Step 6 — constraints
  if (mustSeeLabel != null ||
      dietaryNeeds != null ||
      accessibilityNeeds != null ||
      maxDriveHours != null) {
    final nothing = find.byKey(const Key('trip-nothing-specific'));
    final tile = tester.widget<CheckboxListTile>(nothing);
    if (tile.value == true) {
      await tester.tap(nothing);
      await tester.pumpAndSettle();
    }
    if (mustSeeLabel != null) {
      await tester.tap(find.byKey(Key('trip-must-see-$mustSeeLabel')));
      await tester.pumpAndSettle();
    }
    if (dietaryNeeds != null) {
      await tester.enterText(
        find.byKey(const Key('trip-dietary')),
        dietaryNeeds,
      );
    }
    if (accessibilityNeeds != null) {
      await tester.enterText(
        find.byKey(const Key('trip-accessibility')),
        accessibilityNeeds,
      );
    }
    if (maxDriveHours != null) {
      await tester.enterText(
        find.byKey(const Key('trip-max-drive')),
        maxDriveHours,
      );
    }
  }
}
