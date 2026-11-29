import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/build/trip_gen/trip_questionnaire_who_step.dart';
import 'package:helm_mobile/theme/helm_theme.dart';
import 'package:helm_mobile/theme/helm_typography.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('companionship quote preserves exact diacritics and punctuation', () {
    expect(
      TripWhoCompanionshipQuote.text.runes.toList(),
      TripWhoCompanionshipQuote.codePoints,
    );
    expect(
      TripWhoCompanionshipQuote.text,
      'لِلرِّحْلَةِ جَمَالٌ، وَلِلرِّفْقَةِ جَمَالٌ آخَرُ.',
    );
  });

  for (final (name, theme) in <(String, ThemeData)>[
    ('light', HelmTheme.light()),
    ('dark', HelmTheme.dark()),
  ]) {
    testWidgets('WHO step renders Gulzar quote in $name theme', (tester) async {
      var answers = const TripAnswers(adultCount: 2, travelerCount: 2);
      await tester.pumpWidget(
        MaterialApp(
          theme: theme,
          home: Scaffold(
            body: StatefulBuilder(
              builder: (context, setState) {
                return SingleChildScrollView(
                  child: TripQuestionnaireWhoStep(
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

      expect(find.text("Who's coming along?"), findsOneWidget);
      expect(find.textContaining('beauty of'), findsNothing);
      expect(find.textContaining('journey has a beauty'), findsNothing);
      expect(find.textContaining('Aref Ruqaa'), findsNothing);
      expect(find.textContaining('Amiri'), findsNothing);
      expect(find.textContaining('Compare quote'), findsNothing);

      final quote = tester.widget<Text>(
        find.byKey(TripWhoCompanionshipQuote.quoteKey),
      );
      expect(quote.data, TripWhoCompanionshipQuote.text);
      expect(quote.textDirection, TextDirection.rtl);
      expect(quote.textAlign, TextAlign.left);
      expect(quote.locale?.languageCode, 'ar');
      expect(quote.style?.fontFamily, HelmFonts.gulzar);
      expect(quote.style?.fontSize, 22);
      expect(quote.style?.fontSize, HelmTypeSize.arabicQuote);
      expect(quote.style?.height, HelmArabicType.quoteLineHeight);
      expect(quote.style?.color, theme.colorScheme.onSurfaceVariant);

      final heading = tester.getRect(find.text("Who's coming along?"));
      final quoteRect =
          tester.getRect(find.byKey(TripWhoCompanionshipQuote.quoteKey));
      expect((quoteRect.left - heading.left).abs(), lessThan(1.0));

      expect(find.byKey(TripQuestionnaireWhoStep.adultsValueKey), findsOneWidget);
      expect(
        find.byKey(TripQuestionnaireWhoStep.childrenValueKey),
        findsOneWidget,
      );

      final childrenInc =
          find.byKey(TripQuestionnaireWhoStep.childrenIncrementKey);
      await tester.ensureVisible(childrenInc);
      await tester.pumpAndSettle();
      await tester.tap(childrenInc);
      await tester.pumpAndSettle();
      expect(answers.childCount, 1);
      expect(answers.childAges, [TripQuestionnaireWhoStep.defaultNewChildAge]);
      expect(find.byKey(const Key('trip-child-age-0')), findsOneWidget);
    });
  }
}
