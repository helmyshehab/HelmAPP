import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/departure_city_picker.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_when_step.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_who_step.dart';
import 'package:helm_mobile/geo/geo_city_fixtures.dart';

/// Sets nights via the WHEN stepper (Flexible / By month).
Future<void> setTripQuestionnaireNights(
  WidgetTester tester,
  int nights,
) async {
  final target = nights.clamp(
    TripQuestionnaireWhenStep.minNights,
    TripQuestionnaireWhenStep.maxNights,
  );
  // Flexible segment shows the nights stepper by default.
  final flexible = find.byKey(TripQuestionnaireWhenStep.segmentFlexibleKey);
  if (flexible.evaluate().isNotEmpty) {
    await tester.tap(flexible);
    await tester.pumpAndSettle();
  }

  int current() {
    final text = tester
        .widget<Text>(find.byKey(TripQuestionnaireWhenStep.nightsValueKey))
        .data;
    return int.tryParse(text ?? '') ?? 0;
  }

  while (current() < target) {
    await tester.tap(find.byKey(TripQuestionnaireWhenStep.nightsIncrementKey));
    await tester.pumpAndSettle();
  }
  while (current() > target) {
    await tester.tap(find.byKey(TripQuestionnaireWhenStep.nightsDecrementKey));
    await tester.pumpAndSettle();
  }
}

Future<void> _stepCounterTo(
  WidgetTester tester, {
  required Key valueKey,
  required Key incrementKey,
  required Key decrementKey,
  required int target,
}) async {
  int current() {
    final text = tester.widget<Text>(find.byKey(valueKey)).data;
    return int.tryParse(text ?? '') ?? 0;
  }

  var guard = 0;
  while (current() < target) {
    guard += 1;
    expect(guard, lessThan(40), reason: 'increment loop for $valueKey');
    final control = find.byKey(incrementKey);
    await tester.ensureVisible(control);
    await tester.pumpAndSettle();
    await tester.tap(control);
    await tester.pumpAndSettle();
  }
  guard = 0;
  while (current() > target) {
    guard += 1;
    expect(guard, lessThan(40), reason: 'decrement loop for $valueKey');
    final control = find.byKey(decrementKey);
    await tester.ensureVisible(control);
    await tester.pumpAndSettle();
    await tester.tap(control);
    await tester.pumpAndSettle();
  }
}

/// Sets adult / child counts via the WHO steppers.
Future<void> setTripQuestionnaireParty(
  WidgetTester tester, {
  required int adults,
  int children = 0,
}) async {
  await _stepCounterTo(
    tester,
    valueKey: TripQuestionnaireWhoStep.adultsValueKey,
    incrementKey: TripQuestionnaireWhoStep.adultsIncrementKey,
    decrementKey: TripQuestionnaireWhoStep.adultsDecrementKey,
    target: adults.clamp(
      TripQuestionnaireWhoStep.minAdults,
      TripQuestionnaireWhoStep.maxParty,
    ),
  );
  await _stepCounterTo(
    tester,
    valueKey: TripQuestionnaireWhoStep.childrenValueKey,
    incrementKey: TripQuestionnaireWhoStep.childrenIncrementKey,
    decrementKey: TripQuestionnaireWhoStep.childrenDecrementKey,
    target: children.clamp(0, TripQuestionnaireWhoStep.maxParty),
  );
}

/// Selects an active geo city from the Q4 departure picker.
Future<void> selectTripDepartureCity(
  WidgetTester tester, {
  required String query,
  required String cityId,
}) async {
  final field = find.byKey(DepartureCityPicker.fieldKey);
  await tester.ensureVisible(field);
  await tester.enterText(field, query);
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 350));
  await tester.pump(); // finish geo lookup without waiting on progress animation
  final option = find.byKey(Key('trip-departure-city-option-$cityId'));
  await tester.ensureVisible(option);
  await tester.tap(option);
  await tester.pump();
}

/// Accepts the Bali route-intent screen when Build inserts it after destination.
Future<void> acceptRouteIntentIfPresent(WidgetTester tester) async {
  final continueBtn = find.byKey(const Key('route-intent-continue'));
  if (continueBtn.evaluate().isEmpty) return;
  await tester.tap(continueBtn);
  await tester.pumpAndSettle();
}

/// Taps questionnaire Continue and dismisses route intent when it appears.
Future<void> tapTripQuestionnaireNext(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
  await tester.pumpAndSettle();
  await acceptRouteIntentIfPresent(tester);
}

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
  // Step 1 — destination (may open Bali route intent before When)
  await tapTripQuestionnaireNext(tester);

  // Step 2 — when
  await setTripQuestionnaireNights(tester, int.parse(nights));
  await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
  await tester.pumpAndSettle();

  // Step 3 — who
  await setTripQuestionnaireParty(
    tester,
    adults: int.parse(adults),
    children: int.parse(children),
  );
  await tester.tap(find.byKey(const Key('trip-questionnaire-next')));
  await tester.pumpAndSettle();

  // Step 4 — budget + verified departure city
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
  if (find.byKey(DepartureCityPicker.fieldKey).evaluate().isNotEmpty) {
    await selectTripDepartureCity(
      tester,
      query: departureCity,
      cityId: seedCairoCityId,
    );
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

  // Step 6 — constraints. The card starts collapsed until firm answers exist.
  expect(
    find.descendant(
      of: find.byKey(const Key('trip-preview-submit')),
      matching: find.text('Create my journey'),
    ),
    findsOneWidget,
  );
  if (mustSeeLabel != null ||
      dietaryNeeds != null ||
      accessibilityNeeds != null ||
      maxDriveHours != null) {
    if (find.byKey(const Key('trip-dietary')).evaluate().isEmpty) {
      final toggle = find.byKey(const Key('trip-specific-requirements'));
      await tester.ensureVisible(toggle);
      await tester.tap(toggle);
      await tester.pumpAndSettle();
    }
    if (mustSeeLabel != null) {
      final mustSee = find.byKey(Key('trip-must-see-$mustSeeLabel'));
      await tester.ensureVisible(mustSee);
      await tester.tap(mustSee);
      await tester.pumpAndSettle();
    }
    if (dietaryNeeds != null) {
      final dietary = find.byKey(const Key('trip-dietary'));
      await tester.ensureVisible(dietary);
      await tester.enterText(dietary, dietaryNeeds);
    }
    if (accessibilityNeeds != null) {
      final accessibility = find.byKey(const Key('trip-accessibility'));
      await tester.ensureVisible(accessibility);
      await tester.enterText(accessibility, accessibilityNeeds);
    }
    if (maxDriveHours != null) {
      final maxDrive = find.byKey(const Key('trip-max-drive'));
      await tester.ensureVisible(maxDrive);
      await tester.enterText(maxDrive, maxDriveHours);
    }
  }
}

/// Wait until Trip Preview is visible after questionnaire submit.
///
/// Route calculation now runs inline (no Suggested Route interstitial).
Future<void> waitForTripPreview(WidgetTester tester) async {
  for (var i = 0; i < 100; i++) {
    await tester.pump(const Duration(milliseconds: 50));
    if (find.byKey(const Key('trip-preview')).evaluate().isNotEmpty) {
      await tester.pumpAndSettle();
      return;
    }
    // returnAnswersOnSubmit pops the questionnaire without opening preview.
    if (find.byKey(const Key('trip-questionnaire')).evaluate().isEmpty) {
      return;
    }
  }
  await tester.pumpAndSettle();
}

/// Submit the final questionnaire step and land on Trip Preview.
Future<void> submitTripQuestionnaireToPreview(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('trip-preview-submit')));
  await waitForTripPreview(tester);
}
