/// Match published destinations to Explore interest chips.
library;

import '../build/trip_gen/trip_answers.dart';
import 'destination_group.dart';
import 'destination_list_item.dart';
import 'place_list_item.dart';

/// One Explore card explaining why a published destination fits an interest.
class InterestDestinationMatch {
  const InterestDestinationMatch({
    required this.destination,
    required this.interest,
    required this.whyMatch,
    required this.exampleActivity,
  });

  final DestinationListItem destination;
  final TripInterest interest;

  /// Explains which area matches and why (tags / published places).
  final String whyMatch;
  final String exampleActivity;
}

/// Tag tokens that signal an interest on destination or place tags.
Set<String> interestTagTokens(TripInterest interest) {
  switch (interest) {
    case TripInterest.culture:
      return const {'culture', 'heritage', 'temple', 'art', 'history'};
    case TripInterest.nature:
      return const {
        'nature',
        'wellness',
        'beach',
        'outdoor',
        'unwind',
        'cliffs',
        'surf',
      };
    case TripInterest.food:
      return const {'food', 'dining', 'culinary', 'restaurant', 'cafe'};
    case TripInterest.nightlife:
      return const {
        'nightlife',
        'night_life',
        'bar',
        'beach_club',
        'party',
        'sunset',
      };
    case TripInterest.adventure:
      return const {'adventure', 'trek', 'rafting', 'outdoor'};
  }
}

/// Place categories that evidence an interest when published.
Set<String> interestPlaceCategories(TripInterest interest) {
  switch (interest) {
    case TripInterest.nightlife:
      return const {'nightlife', 'bar', 'beach_club'};
    case TripInterest.food:
      return const {'restaurant', 'cafe'};
    case TripInterest.culture:
      return const {'attraction', 'activity'};
    case TripInterest.nature:
      return const {'attraction', 'activity'};
    case TripInterest.adventure:
      return const {'activity', 'attraction'};
  }
}

bool _tagHits(Iterable<String> tags, Set<String> tokens) {
  for (final tag in tags) {
    final normalized = tag.trim().toLowerCase().replaceAll(' ', '_');
    if (tokens.contains(normalized)) return true;
    for (final token in tokens) {
      if (normalized.contains(token)) return true;
    }
  }
  return false;
}

bool destinationMatchesInterest(
  DestinationListItem destination,
  TripInterest interest,
) {
  return _tagHits(destination.tags, interestTagTokens(interest));
}

bool placeMatchesInterest(PlaceListItem place, TripInterest interest) {
  final categories = interestPlaceCategories(interest);
  if (categories.contains(place.category.trim().toLowerCase())) {
    return true;
  }
  // Nightlife also accepts beach_club / bar naming in the slug as soft evidence
  // only when the category already matched above — no invented signals.
  return false;
}

PlaceListItem? firstMatchingPlace(
  Iterable<PlaceListItem> places,
  TripInterest interest,
) {
  for (final place in places) {
    if (placeMatchesInterest(place, interest)) return place;
  }
  return null;
}

String whyMatchCopy({
  required TripInterest interest,
  required DestinationListItem destination,
  PlaceListItem? examplePlace,
}) {
  final label = exploreInterestLabel(interest);
  final group = destinationGroupForSlug(destination.slug);
  final area = group == null
      ? destination.nameEn
      : '${destination.nameEn} (${group.labelEn})';
  if (examplePlace != null) {
    return '$label fits $area — published stops include '
        '${examplePlace.categoryLabel}.';
  }
  if (destinationMatchesInterest(destination, interest)) {
    return '$label is reflected in $area’s published tags.';
  }
  return '$label has limited published coverage in $area.';
}

String exampleActivityCopy({
  required TripInterest interest,
  PlaceListItem? examplePlace,
}) {
  if (examplePlace == null) {
    return 'Browse published places on the destination page for concrete ideas.';
  }
  final detail = examplePlace.availableShortDescription;
  if (detail != null && detail.isNotEmpty) {
    return 'Try ${examplePlace.nameEn}: $detail';
  }
  return 'Try ${examplePlace.nameEn}.';
}

/// Build match cards from destinations + optional per-slug published places.
List<InterestDestinationMatch> buildInterestMatches({
  required TripInterest interest,
  required List<DestinationListItem> destinations,
  Map<String, List<PlaceListItem>> placesByDestinationSlug = const {},
}) {
  final matches = <InterestDestinationMatch>[];
  for (final destination in destinations) {
    final places = placesByDestinationSlug[destination.slug] ?? const [];
    final example = firstMatchingPlace(places, interest);
    final tagMatch = destinationMatchesInterest(destination, interest);
    if (!tagMatch && example == null) continue;
    matches.add(
      InterestDestinationMatch(
        destination: destination,
        interest: interest,
        whyMatch: whyMatchCopy(
          interest: interest,
          destination: destination,
          examplePlace: example,
        ),
        exampleActivity: exampleActivityCopy(
          interest: interest,
          examplePlace: example,
        ),
      ),
    );
  }
  return matches;
}
