import 'trip_answers.dart';

/// Temporary demo planner allowlist for questionnaire destination selection.
///
/// Expand only when Helmy unlocks a real plan path for additional slugs.
const Set<String> tripPlannerSupportedDestinationSlugs = {
  'ubud',
};

/// True when [slug] can be planned through the current demo questionnaire path.
bool isTripPlannerDestinationSlugSupported(String slug) {
  final normalized = slug.trim().toLowerCase();
  if (normalized.isEmpty) return false;
  return tripPlannerSupportedDestinationSlugs.contains(normalized);
}

/// Maps a catalog slug to [TripDestinationChoice] when planner-supported.
TripDestinationChoice? tripDestinationChoiceForSlug(String slug) {
  switch (slug.trim().toLowerCase()) {
    case 'ubud':
      return TripDestinationChoice.ubud;
    default:
      return null;
  }
}

/// Catalog slug for a planner destination choice (excludes Surprise).
String? tripDestinationSlugForChoice(TripDestinationChoice choice) {
  switch (choice) {
    case TripDestinationChoice.ubud:
      return 'ubud';
    case TripDestinationChoice.surprise:
    case TripDestinationChoice.istanbul:
      return null;
  }
}
