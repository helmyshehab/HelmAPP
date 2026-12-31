import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:helm_api_client/helm_api_client.dart';

import '../../theme/helm_tokens.dart';
import '../../theme/helm_typography.dart';
import 'departure_city_picker.dart';
import 'trip_answers.dart';
import 'trip_egp_input.dart';

/// Budget step — group EGP amount, coverage, flexibility, optional departure.
class TripQuestionnaireBudgetStep extends StatelessWidget {
  const TripQuestionnaireBudgetStep({
    super.key,
    required this.answers,
    required this.budgetController,
    required this.apiClient,
    required this.onAnswersChanged,
    required this.onBudgetTextChanged,
    required this.onDepartureChanged,
    this.budgetError,
    this.departureError,
    this.stepError,
    this.amountLocked = false,
    this.amountLockedNote,
    this.flightsRequired = false,
  });

  static const Key budgetFieldKey = Key('trip-budget');
  static const Key perTravelerKey = Key('trip-budget-per-traveler');
  static const Key estimateLimitsKey = Key('trip-budget-estimate-limits');
  static const Key kindTargetKey = Key('trip-budget-kind-target');
  static const Key kindFirmKey = Key('trip-budget-kind-firm');
  static const Key flightsRequiredKey = Key('trip-budget-flights-required');
  static const Key departureCityKey = DepartureCityPicker.fieldKey;

  /// UI flexibility labels (planner keeps [budgetKindLabel] wording).
  static String flexibilityLabel(TripBudgetKind kind) {
    switch (kind) {
      case TripBudgetKind.target:
        return 'A little flexible';
      case TripBudgetKind.firmCap:
        return 'Keep it within budget';
    }
  }

  static IconData categoryIcon(TripBudgetCategory category) {
    switch (category) {
      case TripBudgetCategory.flights:
        return Icons.flight_outlined;
      case TripBudgetCategory.stays:
        return Icons.hotel_outlined;
      case TripBudgetCategory.meals:
        return Icons.restaurant_outlined;
      case TripBudgetCategory.activities:
        return Icons.local_activity_outlined;
      case TripBudgetCategory.localTransport:
        return Icons.directions_car_outlined;
    }
  }

  final TripAnswers answers;
  final TextEditingController budgetController;
  final HelmApiClient apiClient;
  final ValueChanged<TripAnswers> onAnswersChanged;
  final VoidCallback onBudgetTextChanged;
  final ValueChanged<DepartureCitySelection?> onDepartureChanged;
  final String? budgetError;
  final String? departureError;
  final String? stepError;

  /// When true, hide the amount field — Money Takes You already collected it.
  final bool amountLocked;
  final String? amountLockedNote;

  /// All-in planner pricing needs flights, so Flights cannot be deselected.
  final bool flightsRequired;

  void _toggleCategory(TripBudgetCategory category, bool selected) {
    if (flightsRequired && category == TripBudgetCategory.flights) return;
    final next = {...answers.budgetCategories};
    if (selected) {
      next.add(category);
    } else {
      next.remove(category);
    }
    onAnswersChanged(answers.copyWith(budgetCategories: next));
  }

  void _setKind(TripBudgetKind kind) {
    if (answers.budgetKind == kind) return;
    onAnswersChanged(answers.copyWith(budgetKind: kind));
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final travelers = answers.resolvedTravelerCount.clamp(1, 20);
    final budget = TripEgpInput.parse(budgetController.text);
    final perTraveler = budget == null ? null : budget ~/ travelers;
    final showDeparture = tripAnswersNeedDepartureCity(answers);
    final surfaceError = budgetError ?? stepError;
    final helmQuote = answers.destination == TripDestinationChoice.thailand;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Your journey, your budget.',
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.fraunces,
            fontSize: HelmTypeSize.section,
            fontWeight: FontWeight.w600,
            height: 1.25,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        Text(
          "Let's find the possibilities within it.",
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            height: 1.4,
          ),
        ),
        if (surfaceError != null) ...[
          const SizedBox(height: HelmSpacing.md),
          Text(
            surfaceError,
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
        if (amountLocked) ...[
          Text(
            key: budgetFieldKey,
            'Group budget · $tripBudgetCurrency ${TripEgpInput.format(budget)}',
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.body,
              fontWeight: FontWeight.w600,
            ),
          ),
          if (amountLockedNote != null) ...[
            const SizedBox(height: HelmSpacing.xs),
            Text(
              amountLockedNote!,
              style: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.meta,
                height: 1.35,
              ),
            ),
          ],
        ] else ...[
          TextField(
            key: budgetFieldKey,
            controller: budgetController,
            keyboardType: TextInputType.number,
            inputFormatters: const <TextInputFormatter>[
              TripEgpThousandsFormatter(),
            ],
            style: TextStyle(
              color: scheme.onSurface,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.body,
              fontWeight: FontWeight.w500,
            ),
            decoration: InputDecoration(
              labelText: 'Group budget ($tripBudgetCurrency)',
              border: const OutlineInputBorder(),
              errorText: budgetError,
              prefixText: '$tripBudgetCurrency ',
              prefixStyle: TextStyle(
                color: scheme.onSurfaceVariant,
                fontFamily: HelmFonts.outfit,
                fontSize: HelmTypeSize.body,
              ),
            ),
            onChanged: (_) => onBudgetTextChanged(),
          ),
          const SizedBox(height: HelmSpacing.sm),
          Text(
            key: perTravelerKey,
            perTraveler == null
                ? 'Average per traveler —'
                : 'Average per traveler · '
                    '$tripBudgetCurrency ${TripEgpInput.format(perTraveler)}',
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.meta,
              height: 1.35,
            ),
          ),
        ],
        const SizedBox(height: HelmSpacing.lg),
        Text(
          'This amount covers',
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        _CoverageGrid(
          selected: answers.budgetCategories,
          hidden: helmQuote ? const {TripBudgetCategory.meals} : const {},
          onToggle: _toggleCategory,
          required: flightsRequired
              ? const {TripBudgetCategory.flights}
              : const {},
          labelFor: (category) => helmQuote &&
                  category == TripBudgetCategory.localTransport
              ? 'Airport transfer'
              : budgetCategoryLabel(category),
        ),
        if (flightsRequired) ...[
          const SizedBox(height: HelmSpacing.sm),
          Text(
            'Flights stay included: HELM’s all-in price starts from your '
            'departure city.',
            key: flightsRequiredKey,
            style: TextStyle(
              color: scheme.onSurfaceVariant,
              fontFamily: HelmFonts.outfit,
              fontSize: HelmTypeSize.meta,
              height: 1.35,
            ),
          ),
        ],
        if (showDeparture) ...[
          const SizedBox(height: HelmSpacing.md),
          DepartureCityPicker(
            apiClient: apiClient,
            selectedId: answers.departureCityId,
            savedAirportCode: answers.savedDepartureAirportCode,
            selectedLabel: answers.departureCity,
            errorText: departureError,
            helperText:
                'Needed for flight planning. Cairo is the primary Egypt-outbound '
                'market in this demo catalog.',
            onSelectionChanged: onDepartureChanged,
          ),
        ],
        const SizedBox(height: HelmSpacing.lg),
        Text(
          'Budget flexibility',
          style: TextStyle(
            color: scheme.onSurface,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.bodySmall,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: HelmSpacing.sm),
        _FlexibilityOption(
          optionKey: kindTargetKey,
          selected: answers.budgetKind == TripBudgetKind.target,
          label: flexibilityLabel(TripBudgetKind.target),
          onTap: () => _setKind(TripBudgetKind.target),
        ),
        const SizedBox(height: HelmSpacing.sm),
        _FlexibilityOption(
          optionKey: kindFirmKey,
          selected: answers.budgetKind == TripBudgetKind.firmCap,
          label: flexibilityLabel(TripBudgetKind.firmCap),
          onTap: () => _setKind(TripBudgetKind.firmCap),
        ),
        const SizedBox(height: HelmSpacing.md),
        Text(
          helmQuote
              ? 'HELM prices flights, the stay, activities, and the airport '
                  'transfer. Cafes and restaurants stay in your plan for '
                  'information and are paid locally.'
              : 'Meals and most local transport aren’t priced in this demo; '
                  'airport-transfer examples are the only transport estimate.',
          key: estimateLimitsKey,
          style: TextStyle(
            color: scheme.onSurfaceVariant,
            fontFamily: HelmFonts.outfit,
            fontSize: HelmTypeSize.meta,
            height: 1.35,
          ),
        ),
      ],
    );
  }
}

class _CoverageGrid extends StatelessWidget {
  const _CoverageGrid({
    required this.selected,
    required this.onToggle,
    required this.labelFor,
    this.hidden = const {},
    this.required = const {},
  });

  final Set<TripBudgetCategory> selected;
  final Set<TripBudgetCategory> hidden;
  final Set<TripBudgetCategory> required;
  final void Function(TripBudgetCategory category, bool selected) onToggle;
  final String Function(TripBudgetCategory category) labelFor;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        const gap = HelmSpacing.sm;
        final width = constraints.maxWidth;
        final columns = width >= 420 ? 3 : 2;
        final tileWidth = (width - gap * (columns - 1)) / columns;
        return Wrap(
          spacing: gap,
          runSpacing: gap,
          children: [
            for (final category in TripBudgetCategory.values)
              if (!hidden.contains(category))
                SizedBox(
                  width: tileWidth,
                  height: 88,
                  child: _CoverageCard(
                    category: category,
                    label: labelFor(category),
                    selected: selected.contains(category),
                    required: required.contains(category),
                    onTap: () => onToggle(category, !selected.contains(category)),
                  ),
                ),
          ],
        );
      },
    );
  }
}

class _CoverageCard extends StatelessWidget {
  const _CoverageCard({
    required this.category,
    required this.label,
    required this.selected,
    required this.onTap,
    this.required = false,
  });

  final TripBudgetCategory category;
  final String label;
  final bool selected;
  final bool required;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      key: Key('trip-budget-category-${category.name}'),
      color: selected ? scheme.primaryContainer : scheme.surfaceContainer,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.md),
        side: BorderSide(
          color: selected ? scheme.primary : scheme.outlineVariant,
          width: selected ? 2 : 1,
        ),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.md),
        child: Semantics(
          button: true,
          selected: selected,
          label: label,
          hint: required ? 'Required for the all-in price' : null,
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: HelmSpacing.sm,
              vertical: HelmSpacing.sm,
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(
                  TripQuestionnaireBudgetStep.categoryIcon(category),
                  size: 22,
                  color: selected
                      ? scheme.onPrimaryContainer
                      : scheme.onSurfaceVariant,
                ),
                const SizedBox(height: HelmSpacing.xs),
                Text(
                  label,
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: selected
                        ? scheme.onPrimaryContainer
                        : scheme.onSurface,
                    fontFamily: HelmFonts.outfit,
                    fontSize: HelmTypeSize.meta,
                    fontWeight: FontWeight.w600,
                    height: 1.2,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _FlexibilityOption extends StatelessWidget {
  const _FlexibilityOption({
    required this.optionKey,
    required this.selected,
    required this.label,
    required this.onTap,
  });

  final Key optionKey;
  final bool selected;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Material(
      key: optionKey,
      color: selected ? scheme.primaryContainer : scheme.surfaceContainer,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(HelmRadius.md),
        side: BorderSide(
          color: selected ? scheme.primary : scheme.outlineVariant,
          width: selected ? 2 : 1,
        ),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(HelmRadius.md),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: HelmSpacing.md,
            vertical: HelmSpacing.md,
          ),
          child: Row(
            children: [
              Icon(
                selected
                    ? Icons.radio_button_checked
                    : Icons.radio_button_off,
                size: 22,
                color: selected ? scheme.primary : scheme.onSurfaceVariant,
              ),
              const SizedBox(width: HelmSpacing.sm),
              Expanded(
                child: Text(
                  label,
                  style: TextStyle(
                    color: selected
                        ? scheme.onPrimaryContainer
                        : scheme.onSurface,
                    fontFamily: HelmFonts.outfit,
                    fontSize: HelmTypeSize.bodySmall,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
