import '../../discover/destination_group.dart';
import 'route_intent.dart';
import 'trip_answers.dart';

/// Planner-supported destination / Bali area slugs for questionnaire selection.
///
/// Bali leaf areas map to the Bali Build umbrella ([TripDestinationChoice.ubud])
/// with [TripAnswers.originatingAreaSlug] set — same as Explore → Build my trip.
const Set<String> tripPlannerSupportedDestinationSlugs = {
  'ubud',
  'uluwatu',
  'canggu',
  'seminyak',
  'bangkok',
  'phuket',
  'chiang-mai',
  'krabi',
  'koh-phi-phi',
  'pattaya',
};

/// True when [slug] can start Build planning through the questionnaire path.
bool isTripPlannerDestinationSlugSupported(String slug) {
  final normalized = slug.trim().toLowerCase();
  if (normalized.isEmpty) return false;
  return tripPlannerSupportedDestinationSlugs.contains(normalized);
}

/// Whether [slug] is a Bali group member that opens Bali route intent.
bool isBaliPlannerEntrySlug(String slug) {
  final normalized = slug.trim().toLowerCase();
  if (normalized.isEmpty) return false;
  final group = destinationGroupById('bali');
  return group?.plannableMemberSlugs.contains(normalized) ?? false;
}

/// Maps a catalog slug to [TripDestinationChoice] when planner-supported.
///
/// Bali areas (including Ubud) return [TripDestinationChoice.ubud]; callers
/// must also set [TripAnswers.originatingAreaSlug] / group id for non-Ubud.
TripDestinationChoice? tripDestinationChoiceForSlug(String slug) {
  final normalized = slug.trim().toLowerCase();
  if (isBaliPlannerEntrySlug(normalized)) {
    return TripDestinationChoice.ubud;
  }
  if (destinationGroupForSlug(normalized)?.id == 'thailand') {
    return TripDestinationChoice.thailand;
  }
  return null;
}

/// Catalog slug for a planner destination choice (excludes Surprise).
///
/// Returns the Bali umbrella slug `ubud` for the Bali choice — use
/// [TripAnswers.originatingAreaSlug] for the concrete area.
String? tripDestinationSlugForChoice(TripDestinationChoice choice) {
  switch (choice) {
    case TripDestinationChoice.ubud:
      return 'ubud';
    case TripDestinationChoice.thailand:
      return 'bangkok';
    case TripDestinationChoice.surprise:
    case TripDestinationChoice.istanbul:
      return null;
  }
}

/// Traveler-facing subtitle for a Bali area row (overnight vs day visit).
String? tripPlannerDestinationSupportLabel(String slug) {
  final normalized = slug.trim().toLowerCase();
  if (!isTripPlannerDestinationSlugSupported(normalized)) {
    return 'Planning coming soon';
  }
  if (baliOvernightCapableAreaSlugs.contains(normalized)) {
    return null;
  }
  if (baliDayVisitAreaSlugs.contains(normalized)) {
    return 'Day visits — overnight not offered yet';
  }
  return null;
}
