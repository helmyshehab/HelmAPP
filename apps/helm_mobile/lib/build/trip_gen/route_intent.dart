/// Upfront Build route intent: how the traveler wants areas chosen.
library;

import '../../discover/destination_group.dart';

/// Chosen at the start of Build for multi-area groups (Bali first).
enum TripRouteIntent {
  /// One overnight base — originating area preselected.
  stayOne,

  /// Traveler picks areas to include; overnight vs day-visit decided later.
  chooseAreas,

  /// Planner rules recommend a route from preferences + published catalog.
  /// Future AI can plug in here without labeling this version as AI-powered.
  helpMeChoose,
}

String routeIntentLabel(TripRouteIntent intent) {
  switch (intent) {
    case TripRouteIntent.stayOne:
      return 'Stay in one area';
    case TripRouteIntent.chooseAreas:
      return 'Choose my areas';
    case TripRouteIntent.helpMeChoose:
      return 'Help me choose';
  }
}

String routeIntentDescription(TripRouteIntent intent) {
  switch (intent) {
    case TripRouteIntent.stayOne:
      return 'Base the whole trip in one place.';
    case TripRouteIntent.chooseAreas:
      return 'Pick the cities and areas you want to include.';
    case TripRouteIntent.helpMeChoose:
      return 'We’ll suggest Bangkok then Phuket for first-time Thailand trips '
          '(or a Bali route from what’s live in the catalog).';
  }
}

TripRouteIntent? tryParseTripRouteIntent(Object? raw) {
  if (raw is! String) return null;
  switch (raw.trim()) {
    case 'stayOne':
      return TripRouteIntent.stayOne;
    case 'chooseAreas':
      return TripRouteIntent.chooseAreas;
    case 'helpMeChoose':
      return TripRouteIntent.helpMeChoose;
    default:
      return null;
  }
}

/// Areas that can hold overnight lodging for Bali v1 (catalog-backed).
const baliOvernightCapableAreaSlugs = <String>{'ubud', 'uluwatu'};

/// Areas that may appear as day visits when published places exist.
const baliDayVisitAreaSlugs = <String>{'canggu', 'seminyak', 'uluwatu'};

/// Whether Build should collect route intent for this destination/group.
bool shouldCollectRouteIntent({
  required String? destinationGroupId,
  required String? originatingAreaSlug,
}) {
  final groupId = destinationGroupId?.trim().toLowerCase();
  if (groupId == 'bali' || groupId == 'thailand') return true;
  final slug = originatingAreaSlug?.trim().toLowerCase() ?? '';
  return slug.isNotEmpty && destinationGroupForSlug(slug)?.id == 'bali';
}

/// Normalize selected area slugs for a route intent choice.
List<String> normalizeSelectedAreaSlugs({
  required TripRouteIntent intent,
  required String originatingAreaSlug,
  required Iterable<String> selected,
  required Iterable<String> eligibleSlugs,
}) {
  final origin = originatingAreaSlug.trim().toLowerCase();
  final eligible = {
    for (final slug in eligibleSlugs) slug.trim().toLowerCase(),
  }.where((s) => s.isNotEmpty).toSet();

  switch (intent) {
    case TripRouteIntent.stayOne:
      if (origin.isNotEmpty && eligible.contains(origin)) return [origin];
      if (eligible.contains('ubud')) return const ['ubud'];
      return eligible.isEmpty ? const [] : [eligible.first];
    case TripRouteIntent.chooseAreas:
      final picked = <String>[];
      for (final slug in selected) {
        final normalized = slug.trim().toLowerCase();
        if (eligible.contains(normalized) && !picked.contains(normalized)) {
          picked.add(normalized);
        }
      }
      if (picked.isEmpty && origin.isNotEmpty && eligible.contains(origin)) {
        return [origin];
      }
      return picked;
    case TripRouteIntent.helpMeChoose:
      // Thailand flagship: recommend Bangkok → Phuket when both are eligible.
      if (eligible.contains('bangkok') && eligible.contains('phuket')) {
        return const ['bangkok', 'phuket'];
      }
      // Bali / other groups: keep selection open for planner overnight fill.
      return const [];
  }
}
