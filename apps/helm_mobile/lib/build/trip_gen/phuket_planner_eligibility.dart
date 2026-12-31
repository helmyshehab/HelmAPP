import 'planner_rollout.dart';
import 'route_intent.dart';
import 'trip_answers.dart';

const phuketPlannerDraftKind = 'phuket_planner_v1';

bool isPhuketPlannerDraftConstraints(Map<String, dynamic> constraints) {
  if (constraints['kind'] == phuketPlannerDraftKind) return true;
  final nested = constraints['phuket'];
  return nested is Map && nested['kind'] == phuketPlannerDraftKind;
}

/// Thailand destinations that use the server planner personalize/generate path.
/// Matches Explore/Build plannable slugs until the Thailand freeze lifts.
const Set<String> thailandPlannerDestinationSlugs = {
  'phuket',
  'bangkok',
};

/// True when Build answers should enter the server Thailand planner flow
/// (Phuket or Bangkok single-city personalize, or Bangkok→Phuket combo).
bool isPhuketPlannerBuild(TripAnswers answers) {
  if (!PlannerRollout.isPhuketPlannerEnabled) return false;
  if (_isThailandPlannerSlug(answers.originatingAreaSlug)) return true;
  final areas = answers.selectedAreaSlugs
      .map((slug) => slug.trim().toLowerCase())
      .where((slug) => slug.isNotEmpty)
      .toList();
  if (areas.length == 1 && _isThailandPlannerSlug(areas.first)) return true;
  if (areas.contains('bangkok') && areas.contains('phuket')) return true;
  if (answers.destination == TripDestinationChoice.thailand &&
      answers.routeIntent == TripRouteIntent.stayOne &&
      _isThailandPlannerSlug(answers.originatingAreaSlug)) {
    return true;
  }
  return false;
}

/// Surprise me + budget-first may hand off to planner with `help_me_choose`.
bool isSurprisePhuketPlannerHandoff(TripAnswers answers) {
  if (!PlannerRollout.isPhuketPlannerEnabled) return false;
  return answers.destination == TripDestinationChoice.surprise;
}

/// All-in Thailand planner pricing starts from the departure city, so the
/// request always includes flights (see [buildPhuketPlannerRequestBody]).
bool plannerRequiresFlights(TripAnswers answers) {
  if (!PlannerRollout.isPhuketLiveItineraryEnabled &&
      !PlannerRollout.isPhuketAllInBudgetEnabled) {
    return false;
  }
  return isPhuketPlannerBuild(answers) ||
      isSurprisePhuketPlannerHandoff(answers);
}

/// Answers with Flights kept in budget coverage when the planner requires it.
TripAnswers withPlannerRequiredCoverage(TripAnswers answers) {
  if (!plannerRequiresFlights(answers) ||
      answers.budgetCategories.contains(TripBudgetCategory.flights)) {
    return answers;
  }
  return answers.copyWith(
    budgetCategories: {...answers.budgetCategories, TripBudgetCategory.flights},
  );
}

bool _isThailandPlannerSlug(String? slug) {
  final normalized = slug?.trim().toLowerCase() ?? '';
  return thailandPlannerDestinationSlugs.contains(normalized);
}

/// True when the traveler selected both Bangkok and Phuket (forced BKK→HKT order).
bool isThailandComboBuild(TripAnswers answers) {
  final areas = answers.selectedAreaSlugs
      .map((slug) => slug.trim().toLowerCase())
      .where((slug) => slug.isNotEmpty)
      .toSet();
  return areas.contains('bangkok') && areas.contains('phuket');
}

/// Combo personalize requires exact check-in / check-out (backend rejects missing checkIn).
String? thailandComboExactDatesGateMessage(TripAnswers answers) {
  if (!isThailandComboBuild(answers)) return null;
  if (answers.dateMode != TripDateMode.exactDates) {
    return 'Bangkok → Phuket trips need exact travel dates.';
  }
  if (answers.exactStartDate == null || answers.exactEndDate == null) {
    return 'Choose exact check-in and check-out dates for Bangkok → Phuket.';
  }
  return null;
}