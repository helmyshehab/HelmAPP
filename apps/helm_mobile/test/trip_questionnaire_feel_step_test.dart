import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_feel_step.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  for (final (name, theme) in <(String, ThemeData)>[
    ('light', HelmTheme.light()),
    ('dark', HelmTheme.dark()),
  ]) {
    testWidgets('feel step copy, assets, and pace in $name', (tester) async {
      var answers = const TripAnswers(
        interests: {TripInterest.culture},
        pace: TripPace.balanced,
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: theme,
          home: Scaffold(
            body: StatefulBuilder(
              builder: (context, setState) {
                return SingleChildScrollView(
                  child: TripQuestionnaireFeelStep(
                    answers: answers,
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

      expect(find.text('What makes your soul wander?'), findsOneWidget);
      expect(
        find.text('Every traveler sees the world differently.'),
        findsOneWidget,
      );
      expect(find.text('1 of 3 selected'), findsOneWidget);
      expect(find.byKey(const Key('trip-interest-culture')), findsOneWidget);
      expect(find.byKey(const Key('trip-interest-adventure')), findsOneWidget);
      expect(find.byKey(const Key('trip-interest-food')), findsOneWidget);
      expect(find.byKey(const Key('trip-interest-nature')), findsOneWidget);

      expect(
        find.text(
          TripQuestionnaireFeelStep.paceDescription(TripPace.relaxed),
        ),
        findsOneWidget,
      );
      expect(
        find.text(
          TripQuestionnaireFeelStep.paceDescription(TripPace.balanced),
        ),
        findsOneWidget,
      );
      expect(
        find.text(
          TripQuestionnaireFeelStep.paceDescription(TripPace.packed),
        ),
        findsOneWidget,
      );

      await tester.ensureVisible(find.byKey(const Key('trip-pace-packed')));
      await tester.tap(find.byKey(const Key('trip-pace-packed')));
      await tester.pumpAndSettle();
      expect(answers.pace, TripPace.packed);
    });
  }

  testWidgets('max three interests and selected count', (tester) async {
    var answers = const TripAnswers(
      interests: {
        TripInterest.culture,
        TripInterest.adventure,
        TripInterest.food,
      },
      pace: TripPace.balanced,
      lifestyle: TripLifestyle.culture,
    );

    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: Scaffold(
          body: StatefulBuilder(
            builder: (context, setState) {
              return SingleChildScrollView(
                child: TripQuestionnaireFeelStep(
                  answers: answers,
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

    expect(find.text('3 of 3 selected'), findsOneWidget);

    await tester.tap(find.byKey(const Key('trip-interest-nature')));
    await tester.pumpAndSettle();
    expect(answers.interests.length, 3);
    expect(answers.interests.contains(TripInterest.nature), isFalse);

    await tester.tap(find.byKey(const Key('trip-interest-food')));
    await tester.pumpAndSettle();
    expect(answers.interests.contains(TripInterest.food), isFalse);
    expect(find.text('2 of 3 selected'), findsOneWidget);

    await tester.tap(find.byKey(const Key('trip-interest-nature')));
    await tester.pumpAndSettle();
    expect(answers.interests.contains(TripInterest.nature), isTrue);
    expect(answers.lifestyle, TripLifestyle.culture);
    expect(find.text('3 of 3 selected'), findsOneWidget);
  });

  testWidgets('narrow layout keeps two-column interest cards', (tester) async {
    await tester.binding.setSurfaceSize(const Size(320, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: const Scaffold(
          body: SingleChildScrollView(
            child: TripQuestionnaireFeelStep(
              answers: TripAnswers(
                interests: {TripInterest.nature},
                pace: TripPace.relaxed,
              ),
              onAnswersChanged: _noopAnswers,
            ),
          ),
        ),
      ),
    );

    final culture = tester.getSize(find.byKey(const Key('trip-interest-culture')));
    final adventure =
        tester.getSize(find.byKey(const Key('trip-interest-adventure')));
    expect(culture.width, closeTo(adventure.width, 0.5));
    expect(culture.height, closeTo(adventure.height, 0.5));
    expect(culture.width, lessThan(200));
  });

  test('pace descriptions match approved copy', () {
    expect(
      TripQuestionnaireFeelStep.paceDescription(TripPace.relaxed),
      'Slow mornings, room to breathe.',
    );
    expect(
      TripQuestionnaireFeelStep.paceDescription(TripPace.balanced),
      'A little exploring, a little unwinding.',
    );
    expect(
      TripQuestionnaireFeelStep.paceDescription(TripPace.packed),
      'Make the most of every moment.',
    );
    expect(paceLabel(TripPace.relaxed), 'Relaxed');
    expect(paceLabel(TripPace.balanced), 'Balanced');
    expect(paceLabel(TripPace.packed), 'Packed');
  });

  test('food alignment and culture overlay stay interest-specific', () {
    expect(
      TripQuestionnaireFeelStep.interestImageAlignment(TripInterest.food),
      const Alignment(0, 0.55),
    );
    expect(
      TripQuestionnaireFeelStep.interestImageAlignment(TripInterest.culture),
      Alignment.center,
    );
    final culture =
        TripQuestionnaireFeelStep.interestOverlayColors(TripInterest.culture);
    final food =
        TripQuestionnaireFeelStep.interestOverlayColors(TripInterest.food);
    expect(culture.length, 3);
    expect(culture[1].a, 0);
    expect(culture.last.a, lessThan(food.last.a));
    expect(
      TripQuestionnaireFeelStep.interestOverlayStops(TripInterest.culture).last,
      1.0,
    );
  });
}

void _noopAnswers(TripAnswers _) {}
