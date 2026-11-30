import '../trip_gen/trip_answers.dart';

/// How the traveler entered the budget amount in Money Takes You.
enum MoneyBudgetEntryMode {
  /// [TripAnswers.budgetEnteredEgp] is already the whole-group total.
  groupTotal,

  /// [TripAnswers.budgetEnteredEgp] is per person; group total scales with party.
  perPerson,
}

/// Group budget used by planning and pricing.
///
/// Returns null when the entered amount or party size is missing/invalid.
int? groupBudgetEgp({
  required int? enteredEgp,
  required MoneyBudgetEntryMode mode,
  required int travelerCount,
}) {
  if (enteredEgp == null || enteredEgp <= 0) return null;
  final travelers = travelerCount.clamp(1, 20);
  switch (mode) {
    case MoneyBudgetEntryMode.groupTotal:
      return enteredEgp;
    case MoneyBudgetEntryMode.perPerson:
      return enteredEgp * travelers;
  }
}

/// Sync [TripAnswers.budgetEgp] from the preserved entry amount + mode + party.
TripAnswers syncGroupBudgetFromEntry(TripAnswers answers) {
  final group = groupBudgetEgp(
    enteredEgp: answers.budgetEnteredEgp ?? answers.budgetEgp,
    mode: answers.budgetEntryMode,
    travelerCount: answers.resolvedTravelerCount.clamp(1, 20),
  );
  if (group == null) {
    return answers.copyWith(clearBudget: true);
  }
  return answers.copyWith(budgetEgp: group);
}

String moneyBudgetEntryModeLabel(MoneyBudgetEntryMode mode) {
  switch (mode) {
    case MoneyBudgetEntryMode.groupTotal:
      return 'For the whole group';
    case MoneyBudgetEntryMode.perPerson:
      return 'Per person';
  }
}
