import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import '../trip_gen/trip_answers.dart';
import '../trip_gen/trip_egp_input.dart';
import 'money_budget.dart';

/// First Money Takes You step — budget amount and group vs per-person mode.
class MoneyTakesYouEntryScreen extends StatefulWidget {
  const MoneyTakesYouEntryScreen({
    super.key,
    required this.initialAnswers,
    required this.onContinue,
  });

  final TripAnswers initialAnswers;
  final ValueChanged<TripAnswers> onContinue;

  static const Key amountFieldKey = Key('money-takes-you-budget');
  static const Key groupModeKey = Key('money-takes-you-mode-group');
  static const Key perPersonModeKey = Key('money-takes-you-mode-per-person');
  static const Key continueKey = Key('money-takes-you-budget-continue');

  @override
  State<MoneyTakesYouEntryScreen> createState() =>
      _MoneyTakesYouEntryScreenState();
}

class _MoneyTakesYouEntryScreenState extends State<MoneyTakesYouEntryScreen> {
  late final TextEditingController _amountController;
  late MoneyBudgetEntryMode _mode;
  String? _error;

  @override
  void initState() {
    super.initState();
    final initial = widget.initialAnswers.budgetEnteredEgp ??
        widget.initialAnswers.budgetEgp;
    _amountController = TextEditingController(text: TripEgpInput.format(initial));
    _mode = widget.initialAnswers.budgetEntryMode;
  }

  @override
  void dispose() {
    _amountController.dispose();
    super.dispose();
  }

  void _continue() {
    final amount = TripEgpInput.parse(_amountController.text);
    final budgetError = amount == null
        ? 'Enter a budget in EGP.'
        : (amount < 5000 || amount > 5000000
            ? 'Use a budget between 5,000 and 5,000,000 EGP.'
            : null);
    if (budgetError != null) {
      setState(() => _error = budgetError);
      return;
    }
    final travelers =
        widget.initialAnswers.resolvedTravelerCount.clamp(1, 20);
    final group = groupBudgetEgp(
      enteredEgp: amount,
      mode: _mode,
      travelerCount: travelers,
    );
    widget.onContinue(
      widget.initialAnswers.copyWith(
        budgetEnteredEgp: amount,
        budgetEntryMode: _mode,
        budgetEgp: group,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      backgroundColor: scheme.surface,
      appBar: AppBar(
        title: const Text('Where does your money take you?'),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(HelmSpacing.screen),
          children: [
            Text(
              'Start with your budget',
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.fraunces,
                fontSize: HelmTypeSize.section,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: HelmSpacing.sm),
            Text(
              'Planning estimates use demo pricing in EGP. We’ll ask the rest '
              'of your trip details next — no destination pick required.',
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.body,
                height: 1.4,
              ),
            ),
            const SizedBox(height: HelmSpacing.lg),
            TextField(
              key: MoneyTakesYouEntryScreen.amountFieldKey,
              controller: _amountController,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: InputDecoration(
                labelText: 'Budget (EGP)',
                errorText: _error,
              ),
              onChanged: (_) {
                if (_error != null) setState(() => _error = null);
              },
            ),
            const SizedBox(height: HelmSpacing.md),
            Text(
              'Is this amount…',
              style: TextStyle(
                color: scheme.onSurface,
                fontFamily: HelmFonts.outfit,
                fontWeight: FontWeight.w600,
              ),
            ),
            RadioListTile<MoneyBudgetEntryMode>(
              key: MoneyTakesYouEntryScreen.groupModeKey,
              value: MoneyBudgetEntryMode.groupTotal,
              groupValue: _mode,
              onChanged: (value) {
                if (value == null) return;
                setState(() => _mode = value);
              },
              title: Text(moneyBudgetEntryModeLabel(MoneyBudgetEntryMode.groupTotal)),
              contentPadding: EdgeInsets.zero,
            ),
            RadioListTile<MoneyBudgetEntryMode>(
              key: MoneyTakesYouEntryScreen.perPersonModeKey,
              value: MoneyBudgetEntryMode.perPerson,
              groupValue: _mode,
              onChanged: (value) {
                if (value == null) return;
                setState(() => _mode = value);
              },
              title: Text(moneyBudgetEntryModeLabel(MoneyBudgetEntryMode.perPerson)),
              contentPadding: EdgeInsets.zero,
            ),
            Text(
              _mode == MoneyBudgetEntryMode.perPerson
                  ? 'We’ll multiply this by your party size once you say who is traveling.'
                  : 'We’ll keep this as your whole-group budget.',
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.meta,
              ),
            ),
            const SizedBox(height: HelmSpacing.xl),
            FilledButton(
              key: MoneyTakesYouEntryScreen.continueKey,
              onPressed: _continue,
              child: const Text('Continue'),
            ),
          ],
        ),
      ),
    );
  }
}
