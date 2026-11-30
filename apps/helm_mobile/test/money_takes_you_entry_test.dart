import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:helm_mobile/build/money_takes_you/money_budget.dart';
import 'package:helm_mobile/build/money_takes_you/money_takes_you_entry_screen.dart';
import 'package:helm_mobile/build/trip_gen/trip_answers.dart';
import 'package:helm_mobile/theme/helm_theme.dart';

void main() {
  testWidgets('budget entry preserves amount and per-person mode', (tester) async {
    TripAnswers? captured;
    await tester.pumpWidget(
      MaterialApp(
        theme: HelmTheme.light(),
        home: MoneyTakesYouEntryScreen(
          initialAnswers: const TripAnswers(),
          onContinue: (answers) => captured = answers,
        ),
      ),
    );

    await tester.enterText(
      find.byKey(MoneyTakesYouEntryScreen.amountFieldKey),
      '50000',
    );
    await tester.tap(find.byKey(MoneyTakesYouEntryScreen.perPersonModeKey));
    await tester.pump();
    await tester.tap(find.byKey(MoneyTakesYouEntryScreen.continueKey));
    await tester.pump();

    expect(captured, isNotNull);
    expect(captured!.budgetEnteredEgp, 50000);
    expect(captured!.budgetEntryMode, MoneyBudgetEntryMode.perPerson);
    // Fresh questionnaire hydrates to 1 adult until Who is answered.
    expect(captured!.budgetEgp, 50000);
  });
}
