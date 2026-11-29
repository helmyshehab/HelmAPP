import 'package:flutter/material.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'trip_answers.dart';

/// Companionship quote for the WHO step (exact diacritics + punctuation).
///
/// لِلرِّحْلَةِ جَمَالٌ، وَلِلرِّفْقَةِ جَمَالٌ آخَرُ.
abstract final class TripWhoCompanionshipQuote {
  static const String text =
      '\u0644\u0650\u0644\u0631\u0650\u0651\u062D\u0652\u0644\u064E\u0629\u0650 '
      '\u062C\u064E\u0645\u064E\u0627\u0644\u064C\u060C '
      '\u0648\u064E\u0644\u0650\u0644\u0631\u0650\u0651\u0641\u0652\u0642\u064E\u0629\u0650 '
      '\u062C\u064E\u0645\u064E\u0627\u0644\u064C '
      '\u0622\u062E\u064E\u0631\u064F.';

  static const List<int> codePoints = <int>[
    0x0644, 0x0650, 0x0644, 0x0631, 0x0650, 0x0651, 0x062D, 0x0652, 0x0644,
    0x064E, 0x0629, 0x0650, 0x0020, 0x062C, 0x064E, 0x0645, 0x064E, 0x0627,
    0x0644, 0x064C, 0x060C, 0x0020, 0x0648, 0x064E, 0x0644, 0x0650, 0x0644,
    0x0631, 0x0650, 0x0651, 0x0641, 0x0652, 0x0642, 0x064E, 0x0629, 0x0650,
    0x0020, 0x062C, 0x064E, 0x0645, 0x064E, 0x0627, 0x0644, 0x064C, 0x0020,
    0x0622, 0x062E, 0x064E, 0x0631, 0x064F, 0x002E,
  ];

  static const Key quoteKey = Key('trip-who-companionship-quote');
}

/// WHO step — party size with decorative Arabic companionship quote.
class TripQuestionnaireWhoStep extends StatelessWidget {
  const TripQuestionnaireWhoStep({
    super.key,
    required this.answers,
    required this.onAnswersChanged,
    this.travelersError,
    this.childrenError,
    this.stepError,
  });

  static const Key adultsValueKey = Key('trip-travelers');
  static const Key adultsDecrementKey = Key('trip-adults-decrement');
  static const Key adultsIncrementKey = Key('trip-adults-increment');
  static const Key childrenValueKey = Key('trip-children');
  static const Key childrenDecrementKey = Key('trip-children-decrement');
  static const Key childrenIncrementKey = Key('trip-children-increment');

  static const int minAdults = 1;
  static const int maxParty = 20;
  static const int minChildAge = 0;
  static const int maxChildAge = 17;
  static const int defaultNewChildAge = 8;

  final TripAnswers answers;
  final ValueChanged<TripAnswers> onAnswersChanged;
  final String? travelersError;
  final String? childrenError;
  final String? stepError;

  int get _adults => answers.resolvedAdultCount.clamp(minAdults, maxParty);
  int get _children => answers.childCount.clamp(0, maxParty);

  void _emitParty({required int adults, required int children}) {
    final safeAdults = adults.clamp(minAdults, maxParty);
    final safeChildren = children.clamp(0, maxParty - safeAdults);
    final ages = List<int>.from(answers.childAges);
    while (ages.length < safeChildren) {
      ages.add(defaultNewChildAge);
    }
    if (ages.length > safeChildren) {
      ages.removeRange(safeChildren, ages.length);
    }
    onAnswersChanged(
      answers.copyWith(
        adultCount: safeAdults,
        childCount: safeChildren,
        travelerCount: safeAdults + safeChildren,
        childAges: ages,
      ),
    );
  }

  void _setChildAge(int index, int age) {
    final ages = List<int>.from(answers.childAges);
    while (ages.length <= index) {
      ages.add(defaultNewChildAge);
    }
    ages[index] = age.clamp(minChildAge, maxChildAge);
    onAnswersChanged(answers.copyWith(childAges: ages));
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final adults = _adults;
    final children = _children;
    final partyError = travelersError ?? stepError;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          "Who's coming along?",
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontSize: HelmTypeSize.section,
            fontWeight: FontWeight.w600,
            height: 1.25,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        // Physically start-align with the LTR heading; keep RTL shaping.
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: Text(
            key: TripWhoCompanionshipQuote.quoteKey,
            TripWhoCompanionshipQuote.text,
            textDirection: TextDirection.rtl,
            textAlign: TextAlign.left,
            locale: const Locale('ar'),
            style: HelmTypography.editorialArabic(
              fontSize: HelmTypeSize.arabicQuote,
              color: scheme.onSurfaceVariant,
              height: HelmArabicType.quoteLineHeight,
            ),
          ),
        ),
        if (partyError != null) ...[
          const SizedBox(height: HelmSpacing.sm),
          Text(
            partyError,
            key: const Key('trip-questionnaire-step-error'),
            style: TextStyle(
              color: scheme.error,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              height: 1.35,
            ),
          ),
        ],
        const SizedBox(height: HelmSpacing.lg),
        _PartyCounter(
          label: 'Adults',
          value: adults,
          valueKey: adultsValueKey,
          decrementKey: adultsDecrementKey,
          incrementKey: adultsIncrementKey,
          onDecrement: adults <= minAdults
              ? null
              : () => _emitParty(adults: adults - 1, children: children),
          onIncrement: adults + children >= maxParty
              ? null
              : () => _emitParty(adults: adults + 1, children: children),
          errorText: travelersError,
        ),
        const SizedBox(height: HelmSpacing.md),
        _PartyCounter(
          label: 'Children',
          value: children,
          valueKey: childrenValueKey,
          decrementKey: childrenDecrementKey,
          incrementKey: childrenIncrementKey,
          onDecrement: children <= 0
              ? null
              : () => _emitParty(adults: adults, children: children - 1),
          onIncrement: adults + children >= maxParty
              ? null
              : () => _emitParty(adults: adults, children: children + 1),
          errorText: childrenError,
        ),
        if (children > 0) ...[
          const SizedBox(height: HelmSpacing.lg),
          Text(
            'Child ages',
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: HelmSpacing.sm),
          for (var i = 0; i < children; i++) ...[
            _PartyCounter(
              label: 'Child ${i + 1}',
              value: i < answers.childAges.length
                  ? answers.childAges[i]
                  : defaultNewChildAge,
              valueKey: Key('trip-child-age-$i'),
              decrementKey: Key('trip-child-age-$i-decrement'),
              incrementKey: Key('trip-child-age-$i-increment'),
              onDecrement: () {
                final current = i < answers.childAges.length
                    ? answers.childAges[i]
                    : defaultNewChildAge;
                if (current <= minChildAge) return;
                _setChildAge(i, current - 1);
              },
              onIncrement: () {
                final current = i < answers.childAges.length
                    ? answers.childAges[i]
                    : defaultNewChildAge;
                if (current >= maxChildAge) return;
                _setChildAge(i, current + 1);
              },
            ),
            if (i < children - 1) const SizedBox(height: HelmSpacing.sm),
          ],
        ],
      ],
    );
  }
}

class _PartyCounter extends StatelessWidget {
  const _PartyCounter({
    required this.label,
    required this.value,
    required this.valueKey,
    required this.decrementKey,
    required this.incrementKey,
    required this.onDecrement,
    required this.onIncrement,
    this.errorText,
  });

  final String label;
  final int value;
  final Key valueKey;
  final Key decrementKey;
  final Key incrementKey;
  final VoidCallback? onDecrement;
  final VoidCallback? onIncrement;
  final String? errorText;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Material(
          color: scheme.surfaceContainer,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(HelmRadius.md),
            side: BorderSide(color: scheme.outlineVariant),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: HelmSpacing.md,
              vertical: HelmSpacing.sm,
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    label,
                    style: TextStyle(
                      color: scheme.onSurface,
                      fontFamily: HelmFonts.outfit,
                      fontSize: HelmTypeSize.bodySmall,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                IconButton.filledTonal(
                  key: decrementKey,
                  visualDensity: VisualDensity.compact,
                  onPressed: onDecrement,
                  icon: const Icon(Icons.remove, size: 18),
                ),
                Padding(
                  padding:
                      const EdgeInsets.symmetric(horizontal: HelmSpacing.sm),
                  child: Text(
                    key: valueKey,
                    '$value',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: scheme.onSurface,
                      fontFamily: HelmFonts.outfit,
                      fontSize: HelmTypeSize.card,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                IconButton.filledTonal(
                  key: incrementKey,
                  visualDensity: VisualDensity.compact,
                  onPressed: onIncrement,
                  icon: const Icon(Icons.add, size: 18),
                ),
              ],
            ),
          ),
        ),
        if (errorText != null) ...[
          const SizedBox(height: HelmSpacing.xs),
          Text(
            errorText!,
            style: TextStyle(
              color: scheme.error,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.bodySmall,
            ),
          ),
        ],
      ],
    );
  }
}
