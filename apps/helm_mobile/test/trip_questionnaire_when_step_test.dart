import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_when_step.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

Future<void> _pumpWhen(
  WidgetTester tester, {
  required ValueNotifier<TripAnswers> answers,
  ThemeData? theme,
  Size size = const Size(390, 844),
}) async {
  await tester.binding.setSurfaceSize(size);
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    MaterialApp(
      theme: theme ?? HelmTheme.light(),
      home: Scaffold(
        body: AnimatedBuilder(
          animation: answers,
          builder: (context, _) {
            return SingleChildScrollView(
              child: TripQuestionnaireWhenStep(
                key: const Key('trip-when-step'),
                answers: answers.value,
                onAnswersChanged: (next) => answers.value = next,
              ),
            );
          },
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('Flexible is nightsOnly only; Approx owns custom window',
      (tester) async {
    final answers = ValueNotifier(const TripAnswers());
    addTearDown(answers.dispose);
    await _pumpWhen(tester, answers: answers);

    expect(answers.value.dateMode, TripDateMode.nightsOnly);
    expect(find.text('Approx. dates'), findsOneWidget);
    expect(find.byKey(TripQuestionnaireWhenStep.nightsIncrementKey), findsOneWidget);
    expect(find.byKey(TripQuestionnaireWhenStep.addWindowKey), findsNothing);
    expect(find.byKey(const Key('trip-flexible-start')), findsNothing);

    await tester.tap(find.byKey(TripQuestionnaireWhenStep.segmentApproxKey));
    await tester.pumpAndSettle();
    expect(answers.value.dateMode, TripDateMode.preferredMonth);
    expect(find.byKey(const Key('trip-preferred-month')), findsOneWidget);
    expect(find.byKey(const Key('trip-flexible-start')), findsNothing);

    await tester.tap(find.byKey(TripQuestionnaireWhenStep.approxWindowOptionKey));
    await tester.pumpAndSettle();
    expect(answers.value.dateMode, TripDateMode.flexibleRange);
    expect(find.byKey(const Key('trip-flexible-start')), findsOneWidget);
    expect(find.byKey(const Key('trip-preferred-month')), findsNothing);

    await tester.tap(find.byKey(TripQuestionnaireWhenStep.approxMonthOptionKey));
    await tester.pumpAndSettle();
    expect(answers.value.dateMode, TripDateMode.preferredMonth);
    expect(find.byKey(const Key('trip-preferred-month')), findsOneWidget);
  });

  testWidgets('nights stepper bounds 1–14 across Flexible and Approx',
      (tester) async {
    final answers = ValueNotifier(const TripAnswers());
    addTearDown(answers.dispose);
    await _pumpWhen(tester, answers: answers);

    await tester.tap(find.byKey(TripQuestionnaireWhenStep.nightsIncrementKey));
    await tester.pumpAndSettle();
    expect(answers.value.nights, 1);

    for (var i = 0; i < 20; i++) {
      await tester.tap(find.byKey(TripQuestionnaireWhenStep.nightsIncrementKey));
      await tester.pump();
    }
    await tester.pumpAndSettle();
    expect(answers.value.nights, 14);

    await tester.tap(find.byKey(TripQuestionnaireWhenStep.segmentApproxKey));
    await tester.pumpAndSettle();
    expect(answers.value.dateMode, TripDateMode.preferredMonth);
    expect(answers.value.nights, 14);

    for (var i = 0; i < 20; i++) {
      await tester.tap(find.byKey(TripQuestionnaireWhenStep.nightsDecrementKey));
      await tester.pump();
    }
    await tester.pumpAndSettle();
    expect(answers.value.nights, 1);
  });

  testWidgets('exact dates derive nights; month cards have a single label',
      (tester) async {
    final answers = ValueNotifier(const TripAnswers());
    addTearDown(answers.dispose);
    await _pumpWhen(tester, answers: answers);

    await tester.tap(find.byKey(TripQuestionnaireWhenStep.segmentExactKey));
    await tester.pumpAndSettle();
    expect(answers.value.dateMode, TripDateMode.exactDates);
    expect(find.byKey(TripQuestionnaireWhenStep.nightsIncrementKey), findsNothing);
    expect(find.byIcon(Icons.calendar_today_outlined), findsWidgets);

    answers.value = answers.value.copyWith(
      exactStartDate: DateTime(2030, 6, 1),
      exactEndDate: DateTime(2030, 6, 5),
      nights: 4,
    );
    await tester.pumpAndSettle();
    expect(find.text('4 nights'), findsOneWidget);

    await tester.tap(find.byKey(TripQuestionnaireWhenStep.segmentApproxKey));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('trip-preferred-month-1')));
    await tester.pumpAndSettle();
    expect(answers.value.preferredMonth, 1);
    expect(find.text('January'), findsOneWidget);
    expect(find.text('JAN'), findsNothing);
    expect(find.textContaining('Year'), findsNothing);
  });

  testWidgets('flexibleRange drafts restore under Approx with custom window',
      (tester) async {
    final answers = ValueNotifier(
      TripAnswers(
        dateMode: TripDateMode.flexibleRange,
        nights: 3,
        flexibleStartDate: DateTime(2030, 4, 1),
        flexibleEndDate: DateTime(2030, 4, 20),
        arrivalTimeMinutes: 15 * 60,
      ),
    );
    addTearDown(answers.dispose);
    await _pumpWhen(tester, answers: answers);

    expect(
      TripQuestionnaireWhenStep.segmentFor(answers.value.dateMode),
      TripWhenSegment.approx,
    );
    expect(find.text('Approx. dates'), findsOneWidget);
    expect(find.byKey(const Key('trip-flexible-start')), findsOneWidget);
    expect(find.byKey(const Key('trip-preferred-month')), findsNothing);
    expect(find.byKey(const Key('trip-arrival-time')), findsOneWidget);
  });

  testWidgets('mode switch keeps stored fields; Flexible forces nightsOnly',
      (tester) async {
    final answers = ValueNotifier(
      TripAnswers(
        dateMode: TripDateMode.exactDates,
        exactStartDate: DateTime(2030, 3, 10),
        exactEndDate: DateTime(2030, 3, 14),
        nights: 4,
        arrivalTimeMinutes: 15 * 60,
        departureTimeMinutes: 10 * 60,
      ),
    );
    addTearDown(answers.dispose);
    await _pumpWhen(tester, answers: answers);

    final keptStart = answers.value.exactStartDate;
    await tester.tap(find.byKey(TripQuestionnaireWhenStep.segmentFlexibleKey));
    await tester.pumpAndSettle();
    expect(answers.value.dateMode, TripDateMode.nightsOnly);
    expect(answers.value.exactStartDate, keptStart);
    expect(answers.value.arrivalTimeMinutes, 15 * 60);
    expect(find.byKey(TripQuestionnaireWhenStep.addWindowKey), findsNothing);
  });

  testWidgets('light/dark and narrow layouts stay exception-free',
      (tester) async {
    for (final theme in [HelmTheme.light(), HelmTheme.dark()]) {
      for (final size in [const Size(320, 640), const Size(390, 844)]) {
        final answers = ValueNotifier(
          const TripAnswers(
            dateMode: TripDateMode.flexibleRange,
            nights: 3,
            preferredMonth: 4,
          ),
        );
        addTearDown(answers.dispose);
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();
        await _pumpWhen(tester, answers: answers, theme: theme, size: size);

        await tester.tap(find.byKey(TripQuestionnaireWhenStep.segmentExactKey));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(TripQuestionnaireWhenStep.segmentApproxKey));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(TripQuestionnaireWhenStep.segmentFlexibleKey));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      }
    }
  });

  test('segment mapping covers all four TripDateMode values', () {
    expect(
      TripQuestionnaireWhenStep.segmentFor(TripDateMode.exactDates),
      TripWhenSegment.exact,
    );
    expect(
      TripQuestionnaireWhenStep.segmentFor(TripDateMode.preferredMonth),
      TripWhenSegment.approx,
    );
    expect(
      TripQuestionnaireWhenStep.segmentFor(TripDateMode.flexibleRange),
      TripWhenSegment.approx,
    );
    expect(
      TripQuestionnaireWhenStep.segmentFor(TripDateMode.nightsOnly),
      TripWhenSegment.flexible,
    );
  });

  test('flexible window shorter than nights fails validation', () {
    final invalid = validateTripAnswers(
      TripAnswers(
        budgetEgp: 85000,
        adultCount: 2,
        nights: 5,
        dateMode: TripDateMode.flexibleRange,
        flexibleStartDate: DateTime(2030, 1, 1),
        flexibleEndDate: DateTime(2030, 1, 3),
      ),
    );
    expect(invalid.datesError, isNotNull);

    final valid = validateTripAnswers(
      TripAnswers(
        budgetEgp: 85000,
        adultCount: 2,
        nights: 2,
        dateMode: TripDateMode.flexibleRange,
        flexibleStartDate: DateTime(2030, 1, 1),
        flexibleEndDate: DateTime(2030, 1, 10),
      ),
    );
    expect(valid.datesError, isNull);
    expect(valid.nightsError, isNull);
  });
}
