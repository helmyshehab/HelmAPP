import 'planner_rollout.dart';
import 'route_intent.dart';
import 'trip_answers.dart';

const phuketPlannerDraftKind = 'phuket_planner_v1';

bool isPhuketPlannerDraftConstraints(Map<String, dynamic> constraints) {
  if (constraints['kind'] == phuketPlannerDraftKind) return true;
  final nested = constraints['phuket'];
  return nested is Map && nested['kind'] == phuketPlannerDraftKind;
}

/// True when Build answers should enter the server Phuket planner flow.
bool isPhuketPlannerBuild(TripAnswers answers) {
  if (!PlannerRollout.isPhuketPlannerEnabled) return false;
  if (_isPhuketAreaSlug(answers.originatingAreaSlug)) return true;
  final areas = answers.selectedAreaSlugs
      .map((slug) => slug.trim().toLowerCase())
      .where((slug) => slug.isNotEmpty)
      .toList();
  if (areas.length == 1 && areas.first == 'phuket') return true;
  if (answers.destination == TripDestinationChoice.thailand &&
      answers.routeIntent == TripRouteIntent.stayOne &&
      _isPhuketAreaSlug(answers.originatingAreaSlug)) {
    return true;
  }
  return false;
}

/// Surprise me + budget-first may hand off to planner with `help_me_choose`.
bool isSurprisePhuketPlannerHandoff(TripAnswers answers) {
  if (!PlannerRollout.isPhuketPlannerEnabled) return false;
  return answers.destination == TripDestinationChoice.surprise;
}

bool _isPhuketAreaSlug(String? slug) => slug?.trim().toLowerCase() == 'phuket';